import XCTest
import SonderAPI
@testable import OfflineCore

final class ProgressQueueTests: XCTestCase {
    @MainActor func testDurableServerScopesAndStaleAcknowledgement() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let file = root.appendingPathComponent("progress.json")
        let a = URL(string: "https://a.example")!, b = URL(string: "https://b.example")!
        let id = UUID(), date = Date(timeIntervalSince1970: 100)
        let old = SonderQueuedProgressUpdate(itemID: id, seconds: 10, duration: 100, updatedAt: date, serverURL: a)
        let newer = SonderQueuedProgressUpdate(itemID: id, seconds: 20, duration: 100, updatedAt: date.addingTimeInterval(1), serverURL: a)
        let other = SonderQueuedProgressUpdate(itemID: id, seconds: 30, duration: 100, updatedAt: date, serverURL: b)
        let queue = SonderProgressQueue(fileURL: file)
        queue.enqueue(old); queue.enqueue(newer); queue.enqueue(old); queue.enqueue(other)
        queue.acknowledge(old)
        let reopened = SonderProgressQueue(fileURL: file)
        XCTAssertEqual(reopened.pending(for: a), [newer])
        XCTAssertEqual(reopened.pending(for: b), [other])
        reopened.acknowledge(newer)
        XCTAssertTrue(reopened.pending(for: a).isEmpty)
        XCTAssertEqual(reopened.pending(for: b), [other])
    }

    @MainActor func testLegacyRequiresExplicitAdoption() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let queue = SonderProgressQueue(fileURL: root.appendingPathComponent("progress.json"))
        let server = URL(string: "https://previous.example")!
        queue.enqueue(SonderQueuedProgressUpdate(itemID: UUID(), seconds: 5, duration: 10))
        XCTAssertTrue(queue.pending(for: server).isEmpty)
        queue.adoptLegacy(for: server)
        XCTAssertEqual(queue.pending(for: server).count, 1)
    }

    func testPlaybackTimestampEncodesForServerConflictResolution() throws {
        let date = Date(timeIntervalSince1970: 100)
        let update = SonderPlaybackStateUpdate(seconds: 10, duration: 100, updatedAt: date)
        let encoded = try JSONEncoder.sonder.encode(update)
        let decoded = try JSONDecoder.sonder.decode(SonderPlaybackStateUpdate.self, from: encoded)
        XCTAssertEqual(decoded.updatedAt, date)
    }

    private struct Refused: Error {}
    private struct Offline: Error {}

    @MainActor private func makeQueue(_ ids: [UUID], server: URL) -> SonderProgressQueue {
        let queue = SonderProgressQueue(fileURL: FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString).appendingPathComponent("progress.json"))
        for (offset, id) in ids.enumerated() {
            queue.enqueue(SonderQueuedProgressUpdate(itemID: id, seconds: 10, duration: 100,
                updatedAt: Date(timeIntervalSince1970: 100 + Double(offset)), serverURL: server))
        }
        return queue
    }

    @MainActor func testRefusedCheckpointDoesNotHoldBackLaterOnes() async throws {
        let server = URL(string: "https://a.example")!, removed = UUID(), second = UUID(), third = UUID()
        let queue = makeQueue([removed, second, third], server: server)
        var sent: [UUID] = []
        try await queue.replay(for: server, refusedAlone: { $0 is Refused }) { update in
            sent.append(update.itemID)
            if update.itemID == removed { throw Refused() }
        }
        XCTAssertEqual(sent, [removed, second, third])
        XCTAssertEqual(queue.pending(for: server).map(\.itemID), [removed])
    }

    @MainActor func testReplayStopsWhenOfflineAndKeepsCheckpointsMadeMeanwhile() async throws {
        let server = URL(string: "https://a.example")!, first = UUID(), second = UUID()
        let queue = makeQueue([first, second], server: server)
        let newer = SonderQueuedProgressUpdate(itemID: first, seconds: 50, duration: 100,
            updatedAt: Date(timeIntervalSince1970: 200), serverURL: server)
        do {
            try await queue.replay(for: server, refusedAlone: { $0 is Refused }) { update in
                if update.itemID == second { throw Offline() }
                queue.enqueue(newer)
            }
            XCTFail("An unreachable server must end the pass")
        } catch is Offline {}
        XCTAssertEqual(queue.pending(for: server).map(\.seconds), [10, 50])
    }

    /// The server saves a checkpoint only when its timestamp is later.
    func testCheckpointsInOneSecondStayOrderedAfterEncoding() throws {
        func onTheWire(_ date: Date) throws -> Date {
            try JSONDecoder.sonder.decode([Date].self, from: JSONEncoder.sonder.encode([date]))[0]
        }
        let first = Date(timeIntervalSince1970: 100.2), now = Date(timeIntervalSince1970: 100.9)
        let second = SonderProgressQueue.checkpointDate(after: first, now: now)
        XCTAssertGreaterThan(try onTheWire(second), try onTheWire(first))
        let serverAhead = Date(timeIntervalSince1970: 130.5)
        XCTAssertGreaterThan(try onTheWire(SonderProgressQueue.checkpointDate(after: serverAhead, now: now)), serverAhead)
        XCTAssertEqual(SonderProgressQueue.checkpointDate(after: first, now: first.addingTimeInterval(10)), first.addingTimeInterval(10))
        XCTAssertEqual(SonderProgressQueue.checkpointDate(after: nil, now: now), now)
    }
}
