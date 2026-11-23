// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/*
 * Handoff — safe ticket resale between strangers.
 *
 * Each ticket is an NFT. The only way to sell one is through this contract,
 * which swaps the buyer's USDC for the ticket in a single transaction:
 * either the buyer gets the ticket AND the seller gets paid, or nothing happens.
 *
 * What this guarantees:
 *   1. Anyone can check who owns a ticket right now (verify()).
 *   2. A resale is atomic — no "paid but never got the ticket".
 *   3. A ticket can't be sold twice — once it moves, the seller no longer has it.
 *   4. At the door, the holder signs a fresh message from their wallet, so a
 *      screenshot of someone else's QR code is useless.
 *
 * Money (USDC, 6 decimals):
 *   Primary sale:  face value -> organizer
 *   Resale:        platform fee -> treasury, royalty -> organizer, rest -> seller
 */

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

contract Handoff is ERC721, ReentrancyGuard, Ownable {
    using SafeERC20 for IERC20;

    // ---------------------------------------------------------------- types

    struct EventInfo {
        address organizer;
        string name;
        uint64 startTime; // unix seconds; sales and resales close at start
        uint128 faceValue; // USDC (6 decimals)
        uint128 maxResalePrice; // resale cap set by the organizer; 0 = resale off
        uint16 royaltyBps; // organizer's cut of each resale, in basis points
        uint32 maxSupply;
        uint32 sold;
    }

    struct TicketView {
        uint256 tokenId;
        address owner;
        uint256 eventId;
        string eventName;
        uint64 startTime;
        uint128 faceValue;
        uint128 maxResalePrice;
        bool checkedIn;
        uint256 listedPrice; // 0 = not for sale
    }

    // ------------------------------------------------------------- storage

    uint16 public constant MAX_PLATFORM_FEE_BPS = 500; // 5%
    uint16 public constant MAX_ROYALTY_BPS = 1000; // 10%
    uint256 public constant CHECKIN_WINDOW = 5 minutes; // how long a door QR stays valid

    IERC20 public immutable usdc;
    /// Block this contract was deployed in. Apps read history from here instead of block 0,
    /// because public RPC nodes reject log queries over very large block ranges.
    uint256 public immutable deployBlock;
    address public treasury;
    uint16 public platformFeeBps;

    uint256 public nextEventId = 1;
    uint256 public nextTokenId = 1;

    mapping(uint256 => EventInfo) public eventInfo; // eventId => event
    mapping(uint256 => uint256) public eventOf; // tokenId => eventId
    mapping(uint256 => bool) public checkedIn; // tokenId => used
    mapping(uint256 => uint256) public listingPrice; // tokenId => price (0 = not listed)
    mapping(uint256 => mapping(address => bool)) public isDoorStaff; // eventId => staff => allowed

    bool private _contractMove; // true only while this contract is moving a ticket

    // -------------------------------------------------------------- events

    event EventCreated(
        uint256 indexed eventId, address indexed organizer, string name, uint128 faceValue, uint128 maxResalePrice
    );
    event DoorStaffSet(uint256 indexed eventId, address indexed staff, bool allowed);
    event TicketBought(uint256 indexed tokenId, uint256 indexed eventId, address indexed buyer, uint256 price);
    event Listed(uint256 indexed tokenId, address indexed seller, uint256 price);
    event ListingCancelled(uint256 indexed tokenId);
    event Resold(
        uint256 indexed tokenId,
        address indexed seller,
        address indexed buyer,
        uint256 price,
        uint256 fee,
        uint256 royalty
    );
    event Gifted(uint256 indexed tokenId, address indexed from, address indexed to);
    event CheckedIn(uint256 indexed tokenId, address indexed holder, address indexed staff);

    // -------------------------------------------------------------- errors

    error NotOrganizer();
    error NotTicketOwner();
    error NotDoorStaff();
    error EventNotFound();
    error EventStarted();
    error SoldOut();
    error AlreadyUsed();
    error BadPrice();
    error ResaleDisabled();
    error NotListed();
    error PriceChanged();
    error CannotBuyOwnTicket();
    error BadSignature();
    error SignatureExpired();
    error TransfersGoThroughHandoff();
    error FeeTooHigh();
    error ZeroAddress();

    // --------------------------------------------------------- constructor

    constructor(IERC20 usdc_, address treasury_, uint16 platformFeeBps_)
        ERC721("Handoff Ticket", "HTIX")
        Ownable(msg.sender)
    {
        if (address(usdc_) == address(0) || treasury_ == address(0)) {
            revert ZeroAddress();
        }
        if (platformFeeBps_ > MAX_PLATFORM_FEE_BPS) revert FeeTooHigh();
        usdc = usdc_;
        deployBlock = block.number;
        treasury = treasury_;
        platformFeeBps = platformFeeBps_;
    }

    // ------------------------------------------------------------ organizer

    function createEvent(
        string calldata name,
        uint64 startTime,
        uint128 faceValue,
        uint128 maxResalePrice,
        uint16 royaltyBps,
        uint32 maxSupply
    ) external returns (uint256 eventId) {
        if (startTime <= block.timestamp) revert EventStarted();
        // maxResalePrice == 0 means resale is turned off (gifting still works).
        if (royaltyBps > MAX_ROYALTY_BPS) revert FeeTooHigh();
        if (maxSupply == 0) revert SoldOut();

        eventId = nextEventId++;
        eventInfo[eventId] = EventInfo({
            organizer: msg.sender,
            name: name,
            startTime: startTime,
            faceValue: faceValue,
            maxResalePrice: maxResalePrice,
            royaltyBps: royaltyBps,
            maxSupply: maxSupply,
            sold: 0
        });
        emit EventCreated(eventId, msg.sender, name, faceValue, maxResalePrice);
    }

    function setDoorStaff(uint256 eventId, address staff, bool allowed) external {
        if (eventInfo[eventId].organizer != msg.sender) revert NotOrganizer();
        isDoorStaff[eventId][staff] = allowed;
        emit DoorStaffSet(eventId, staff, allowed);
    }

    // --------------------------------------------------------- primary sale

    function buyTicket(uint256 eventId) external nonReentrant returns (uint256 tokenId) {
        EventInfo storage e = _event(eventId);
        if (block.timestamp >= e.startTime) revert EventStarted();
        if (e.sold >= e.maxSupply) revert SoldOut();

        e.sold += 1;
        tokenId = nextTokenId++;
        eventOf[tokenId] = eventId;
        _safeMint(msg.sender, tokenId);

        if (e.faceValue > 0) usdc.safeTransferFrom(msg.sender, e.organizer, e.faceValue);
        emit TicketBought(tokenId, eventId, msg.sender, e.faceValue);
    }

    // --------------------------------------------------------------- resale

    /// List a ticket for sale. It stays in your wallet until someone buys it.
    function list(uint256 tokenId, uint256 price) external {
        if (ownerOf(tokenId) != msg.sender) revert NotTicketOwner();
        EventInfo storage e = _event(eventOf[tokenId]);
        if (block.timestamp >= e.startTime) revert EventStarted();
        if (checkedIn[tokenId]) revert AlreadyUsed();
        if (e.maxResalePrice == 0) revert ResaleDisabled();
        if (price == 0 || price > e.maxResalePrice) revert BadPrice();

        listingPrice[tokenId] = price;
        emit Listed(tokenId, msg.sender, price);
    }

    function cancelListing(uint256 tokenId) external {
        if (ownerOf(tokenId) != msg.sender) revert NotTicketOwner();
        if (listingPrice[tokenId] == 0) revert NotListed();
        delete listingPrice[tokenId];
        emit ListingCancelled(tokenId);
    }

    /// Buy a listed ticket. USDC and ticket swap in one transaction.
    /// `expectedPrice` protects the buyer if the seller changes the price at the last second.
    function buyResale(uint256 tokenId, uint256 expectedPrice) external nonReentrant {
        uint256 price = listingPrice[tokenId];
        if (price == 0) revert NotListed();
        if (price != expectedPrice) revert PriceChanged();

        address seller = ownerOf(tokenId);
        if (seller == msg.sender) revert CannotBuyOwnTicket();
        EventInfo storage e = _event(eventOf[tokenId]);
        if (block.timestamp >= e.startTime) revert EventStarted();
        if (checkedIn[tokenId]) revert AlreadyUsed();

        uint256 fee = (price * platformFeeBps) / 10_000;
        uint256 royalty = (price * e.royaltyBps) / 10_000;
        uint256 toSeller = price - fee - royalty;

        // Effects first: move the ticket (this also clears the listing).
        _move(seller, msg.sender, tokenId);

        // Then payments. If any of these fail, the whole transaction reverts —
        // including the ticket move above. That is the "atomic swap".
        if (fee > 0) usdc.safeTransferFrom(msg.sender, treasury, fee);
        if (royalty > 0) usdc.safeTransferFrom(msg.sender, e.organizer, royalty);
        usdc.safeTransferFrom(msg.sender, seller, toSeller);

        emit Resold(tokenId, seller, msg.sender, price, fee, royalty);
    }

    /// Give a ticket to a friend for free.
    function gift(uint256 tokenId, address to) external {
        if (ownerOf(tokenId) != msg.sender) revert NotTicketOwner();
        if (to == address(0)) revert ZeroAddress();
        if (checkedIn[tokenId]) revert AlreadyUsed();
        _move(msg.sender, to, tokenId);
        emit Gifted(tokenId, msg.sender, to);
    }

    // ------------------------------------------------------------- the door

    /// The message a holder signs to prove, right now, that they control the ticket.
    function checkInHash(uint256 tokenId, uint256 timestamp) public view returns (bytes32) {
        return keccak256(abi.encodePacked("HANDOFF_CHECKIN", block.chainid, address(this), tokenId, timestamp));
    }

    /// Door staff scan the holder's QR (tokenId, timestamp, signature) and call this.
    function checkIn(uint256 tokenId, uint256 timestamp, bytes calldata signature) external {
        uint256 eventId = eventOf[tokenId];
        EventInfo storage e = _event(eventId);
        if (msg.sender != e.organizer && !isDoorStaff[eventId][msg.sender]) revert NotDoorStaff();
        if (checkedIn[tokenId]) revert AlreadyUsed();
        if (timestamp + CHECKIN_WINDOW < block.timestamp || timestamp > block.timestamp + 1 minutes) {
            revert SignatureExpired();
        }

        address holder = ownerOf(tokenId);
        bytes32 digest = MessageHashUtils.toEthSignedMessageHash(checkInHash(tokenId, timestamp));
        // Works for normal wallets and smart-contract (account abstraction) wallets.
        if (!SignatureChecker.isValidSignatureNow(holder, digest, signature)) revert BadSignature();

        checkedIn[tokenId] = true;
        delete listingPrice[tokenId];
        emit CheckedIn(tokenId, holder, msg.sender);
    }

    // ---------------------------------------------------------------- views

    /// Everything a buyer needs to check before paying.
    function verify(uint256 tokenId) public view returns (TicketView memory t) {
        address owner_ = ownerOf(tokenId); // reverts for tickets that don't exist
        uint256 eventId = eventOf[tokenId];
        EventInfo storage e = eventInfo[eventId];
        t = TicketView({
            tokenId: tokenId,
            owner: owner_,
            eventId: eventId,
            eventName: e.name,
            startTime: e.startTime,
            faceValue: e.faceValue,
            maxResalePrice: e.maxResalePrice,
            checkedIn: checkedIn[tokenId],
            listedPrice: listingPrice[tokenId]
        });
    }

    /// All tickets held by `holder`. Loops over every ticket: fine for a demo, not for millions.
    function ticketsOf(address holder) external view returns (TicketView[] memory out) {
        uint256 n = balanceOf(holder);
        out = new TicketView[](n);
        uint256 j;
        for (uint256 id = 1; id < nextTokenId && j < n; id++) {
            if (_ownerOf(id) == holder) out[j++] = verify(id);
        }
    }

    /// All tickets currently for sale.
    function listings() external view returns (TicketView[] memory out) {
        uint256 count;
        for (uint256 id = 1; id < nextTokenId; id++) {
            if (listingPrice[id] > 0) count++;
        }
        out = new TicketView[](count);
        uint256 j;
        for (uint256 id = 1; id < nextTokenId; id++) {
            if (listingPrice[id] > 0) out[j++] = verify(id);
        }
    }

    // ---------------------------------------------------------------- admin

    function setTreasury(address treasury_) external onlyOwner {
        if (treasury_ == address(0)) revert ZeroAddress();
        treasury = treasury_;
    }

    function setPlatformFee(uint16 bps) external onlyOwner {
        if (bps > MAX_PLATFORM_FEE_BPS) revert FeeTooHigh();
        platformFeeBps = bps;
    }

    // ------------------------------------------------------------- internal

    function _event(uint256 eventId) internal view returns (EventInfo storage e) {
        e = eventInfo[eventId];
        if (e.organizer == address(0)) revert EventNotFound();
    }

    function _move(address from, address to, uint256 tokenId) internal {
        _contractMove = true;
        _transfer(from, to, tokenId);
        _contractMove = false;
    }

    /// Every mint and transfer passes through here. Ordinary ERC-721 transfers
    /// (transferFrom, marketplaces like OpenSea) are blocked, so the price cap
    /// and the atomic swap can't be bypassed on-chain.
    function _update(address to, uint256 tokenId, address auth) internal override returns (address from) {
        from = _ownerOf(tokenId);
        if (from != address(0)) {
            if (!_contractMove) revert TransfersGoThroughHandoff();
            delete listingPrice[tokenId]; // a ticket that moved is never still for sale
        }
        return super._update(to, tokenId, auth);
    }
}
