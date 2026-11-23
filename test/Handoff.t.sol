// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {Handoff} from "../src/Handoff.sol";
import {MockUSDC} from "./mocks/MockUSDC.sol";

/// Each test is one claim from the design doc. If a test fails, the claim is false.
contract HandoffTest is Test {
    Handoff handoff;
    MockUSDC usdc;

    address treasury = makeAddr("treasury");
    address organizer = makeAddr("organizer");
    address door = makeAddr("door");
    address carol = makeAddr("carol");
    // Alice and Bob need private keys so they can sign check-in messages.
    uint256 aliceKey = 0xA11CE;
    uint256 bobKey = 0xB0B;
    address alice = vm.addr(aliceKey);
    address bob = vm.addr(bobKey);

    uint256 eventId;
    uint64 startTime;

    uint128 constant FACE = 40e6; // $40.00 (USDC has 6 decimals)
    uint128 constant CAP = 40e6; // resale capped at face value
    uint16 constant ROYALTY = 500; // 5% to the organizer
    uint16 constant FEE = 250; // 2.5% to the platform

    function setUp() public {
        usdc = new MockUSDC();
        handoff = new Handoff(usdc, treasury, FEE);

        address[3] memory buyers = [alice, bob, carol];
        for (uint256 i; i < buyers.length; i++) {
            usdc.mint(buyers[i], 1_000e6);
            vm.prank(buyers[i]);
            usdc.approve(address(handoff), type(uint256).max);
        }

        startTime = uint64(block.timestamp + 7 days);
        vm.startPrank(organizer);
        eventId = handoff.createEvent("Campus Fall Show", startTime, FACE, CAP, ROYALTY, 100);
        handoff.setDoorStaff(eventId, door, true);
        vm.stopPrank();
    }

    // ------------------------------------------------------------ helpers

    function _buy(address who) internal returns (uint256 id) {
        vm.prank(who);
        id = handoff.buyTicket(eventId);
    }

    function _list(address who, uint256 id, uint256 price) internal {
        vm.prank(who);
        handoff.list(id, price);
    }

    function _sign(uint256 key, uint256 id, uint256 ts) internal view returns (bytes memory) {
        bytes32 digest = MessageHashUtils.toEthSignedMessageHash(handoff.checkInHash(id, ts));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }

    function test_RecordsDeployBlock() public view {
        assertEq(handoff.deployBlock(), block.number);
    }

    // ------------------------------------------------------- primary sale

    function test_PrimarySalePaysOrganizerFaceValue() public {
        uint256 id = _buy(alice);
        assertEq(handoff.ownerOf(id), alice);
        assertEq(usdc.balanceOf(organizer), FACE);
    }

    function test_CannotBuyPastMaxSupply() public {
        vm.prank(organizer);
        uint256 small = handoff.createEvent("Tiny Gig", startTime, FACE, CAP, 0, 1);
        vm.prank(alice);
        handoff.buyTicket(small);
        vm.prank(bob);
        vm.expectRevert(Handoff.SoldOut.selector);
        handoff.buyTicket(small);
    }

    // -------------------------------------------- claim 1: verify first

    function test_AnyoneCanVerifyBeforePaying() public {
        uint256 id = _buy(alice);
        Handoff.TicketView memory t = handoff.verify(id);
        assertEq(t.owner, alice);
        assertEq(t.eventName, "Campus Fall Show");
        assertFalse(t.checkedIn);
        assertEq(t.listedPrice, 0);
    }

    function test_VerifyRevertsForFakeTicket() public {
        vm.expectRevert(); // ERC721NonexistentToken
        handoff.verify(999);
    }

    // ---------------------------------------- claim 2: atomic swap

    function test_ResaleSwapsTicketAndSplitsMoney() public {
        uint256 id = _buy(alice);
        _list(alice, id, CAP);
        uint256 aliceBefore = usdc.balanceOf(alice);
        uint256 orgBefore = usdc.balanceOf(organizer);

        vm.prank(bob);
        handoff.buyResale(id, CAP);

        assertEq(handoff.ownerOf(id), bob);
        assertEq(usdc.balanceOf(treasury), 1e6); // 2.5% of $40
        assertEq(usdc.balanceOf(organizer) - orgBefore, 2e6); // 5% of $40
        assertEq(usdc.balanceOf(alice) - aliceBefore, 37e6); // the rest
        assertEq(handoff.listingPrice(id), 0);
    }

    function test_IfBuyerCannotPayNothingMoves() public {
        uint256 id = _buy(alice);
        _list(alice, id, CAP);
        vm.prank(carol);
        usdc.approve(address(handoff), 0); // carol can't pay

        vm.prank(carol);
        vm.expectRevert(); // ERC20InsufficientAllowance
        handoff.buyResale(id, CAP);

        assertEq(handoff.ownerOf(id), alice); // ticket never moved
        assertEq(handoff.listingPrice(id), CAP); // still for sale
    }

    function test_SellerCannotRaisePriceOnBuyer() public {
        uint256 id = _buy(alice);
        _list(alice, id, 30e6);
        _list(alice, id, CAP); // seller bumps the price just before bob's tx lands
        vm.prank(bob);
        vm.expectRevert(Handoff.PriceChanged.selector);
        handoff.buyResale(id, 30e6);
    }

    function testFuzz_SplitAlwaysAddsUpToPrice(uint256 price, uint16 feeBps, uint16 royaltyBps) public {
        feeBps = uint16(bound(feeBps, 0, handoff.MAX_PLATFORM_FEE_BPS()));
        royaltyBps = uint16(bound(royaltyBps, 0, handoff.MAX_ROYALTY_BPS()));
        price = bound(price, 1, 1_000e6);

        handoff.setPlatformFee(feeBps);
        vm.prank(organizer);
        uint256 ev = handoff.createEvent("Fuzz", startTime, 0, uint128(price), royaltyBps, 10);
        vm.prank(alice);
        uint256 id = handoff.buyTicket(ev);
        _list(alice, id, price);

        uint256 total =
            usdc.balanceOf(alice) + usdc.balanceOf(bob) + usdc.balanceOf(organizer) + usdc.balanceOf(treasury);
        vm.prank(bob);
        handoff.buyResale(id, price);
        uint256 totalAfter =
            usdc.balanceOf(alice) + usdc.balanceOf(bob) + usdc.balanceOf(organizer) + usdc.balanceOf(treasury);

        assertEq(totalAfter, total); // no money created or lost
        assertEq(1_000e6 - usdc.balanceOf(bob), price); // buyer paid exactly the price
    }

    // --------------------------------------- claim 3: can't sell twice

    function test_OldSellerCannotSellAgain() public {
        uint256 id = _buy(alice);
        _list(alice, id, CAP);
        vm.prank(bob);
        handoff.buyResale(id, CAP);

        vm.prank(alice);
        vm.expectRevert(Handoff.NotTicketOwner.selector);
        handoff.list(id, CAP);

        vm.prank(carol);
        vm.expectRevert(Handoff.NotListed.selector);
        handoff.buyResale(id, CAP);
    }

    function test_DirectTransfersAreBlocked() public {
        uint256 id = _buy(alice);
        vm.prank(alice);
        vm.expectRevert(Handoff.TransfersGoThroughHandoff.selector);
        handoff.transferFrom(alice, bob, id);
    }

    function test_GiftClearsListing() public {
        uint256 id = _buy(alice);
        _list(alice, id, CAP);
        vm.prank(alice);
        handoff.gift(id, carol);
        assertEq(handoff.ownerOf(id), carol);
        assertEq(handoff.listingPrice(id), 0);
    }

    // ---------------------------------------------------- price cap

    function test_CannotListAboveCap() public {
        uint256 id = _buy(alice);
        vm.prank(alice);
        vm.expectRevert(Handoff.BadPrice.selector);
        handoff.list(id, CAP + 1);
    }

    function test_CapZeroTurnsResaleOff() public {
        vm.prank(organizer);
        uint256 ev = handoff.createEvent("No Resale", startTime, FACE, 0, 0, 10);
        vm.prank(alice);
        uint256 id = handoff.buyTicket(ev);
        vm.prank(alice);
        vm.expectRevert(Handoff.ResaleDisabled.selector);
        handoff.list(id, 1);
    }

    function test_OnlyOwnerCanList() public {
        uint256 id = _buy(alice);
        vm.prank(bob);
        vm.expectRevert(Handoff.NotTicketOwner.selector);
        handoff.list(id, CAP);
    }

    // -------------------------------------------- claim 4: the door

    function test_HolderChecksInOnce() public {
        uint256 id = _buy(alice);
        bytes memory sig = _sign(aliceKey, id, block.timestamp);
        vm.prank(door);
        handoff.checkIn(id, block.timestamp, sig);
        assertTrue(handoff.checkedIn(id));

        sig = _sign(aliceKey, id, block.timestamp);
        vm.prank(door);
        vm.expectRevert(Handoff.AlreadyUsed.selector);
        handoff.checkIn(id, block.timestamp, sig);
    }

    function test_ScreenshotOfSomeoneElsesQrFails() public {
        uint256 id = _buy(alice);
        bytes memory bobsSig = _sign(bobKey, id, block.timestamp); // bob signs for alice's ticket
        vm.prank(door);
        vm.expectRevert(Handoff.BadSignature.selector);
        handoff.checkIn(id, block.timestamp, bobsSig);
    }

    function test_OldQrExpires() public {
        uint256 id = _buy(alice);
        uint256 ts = block.timestamp;
        bytes memory sig = _sign(aliceKey, id, ts);
        vm.warp(ts + 6 minutes);
        vm.prank(door);
        vm.expectRevert(Handoff.SignatureExpired.selector);
        handoff.checkIn(id, ts, sig);
    }

    function test_SellerCannotUseOldQrAfterSelling() public {
        uint256 id = _buy(alice);
        bytes memory aliceSig = _sign(aliceKey, id, block.timestamp); // alice makes a QR...
        _list(alice, id, CAP);
        vm.prank(bob);
        handoff.buyResale(id, CAP); // ...then sells

        vm.prank(door);
        vm.expectRevert(Handoff.BadSignature.selector); // her QR no longer works
        handoff.checkIn(id, block.timestamp, aliceSig);
    }

    function test_OnlyStaffCanCheckIn() public {
        uint256 id = _buy(alice);
        bytes memory sig = _sign(aliceKey, id, block.timestamp);
        vm.prank(carol);
        vm.expectRevert(Handoff.NotDoorStaff.selector);
        handoff.checkIn(id, block.timestamp, sig);
    }

    function test_UsedTicketCannotBeResoldOrGifted() public {
        uint256 id = _buy(alice);
        bytes memory sig = _sign(aliceKey, id, block.timestamp);
        vm.prank(door);
        handoff.checkIn(id, block.timestamp, sig);

        vm.startPrank(alice);
        vm.expectRevert(Handoff.AlreadyUsed.selector);
        handoff.list(id, CAP);
        vm.expectRevert(Handoff.AlreadyUsed.selector);
        handoff.gift(id, bob);
        vm.stopPrank();
    }

    // ------------------------------------------------------- timing

    function test_SalesCloseAtStart() public {
        uint256 id = _buy(alice);
        _list(alice, id, CAP);
        vm.warp(startTime);

        vm.prank(bob);
        vm.expectRevert(Handoff.EventStarted.selector);
        handoff.buyTicket(eventId);

        vm.prank(bob);
        vm.expectRevert(Handoff.EventStarted.selector);
        handoff.buyResale(id, CAP);
    }

    // -------------------------------------------------------- admin

    function test_PlatformFeeHardCappedAtFivePercent() public {
        vm.expectRevert(Handoff.FeeTooHigh.selector);
        handoff.setPlatformFee(501);
    }

    function test_OnlyOwnerSetsFee() public {
        vm.prank(alice);
        vm.expectRevert(); // OwnableUnauthorizedAccount
        handoff.setPlatformFee(100);
    }

    // -------------------------------------------------------- views

    function test_TicketsOfAndListings() public {
        uint256 a = _buy(alice);
        _buy(bob);
        uint256 c = _buy(alice);
        _list(alice, c, 35e6);

        Handoff.TicketView[] memory mine = handoff.ticketsOf(alice);
        assertEq(mine.length, 2);
        assertEq(mine[0].tokenId, a);
        assertEq(mine[1].tokenId, c);

        Handoff.TicketView[] memory open = handoff.listings();
        assertEq(open.length, 1);
        assertEq(open[0].listedPrice, 35e6);
    }
}
