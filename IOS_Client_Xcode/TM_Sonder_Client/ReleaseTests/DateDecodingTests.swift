import XCTest
@testable import OfflineCore

final class DateDecodingTests: XCTestCase {
    private func decode(_ value: String) throws -> Date {
        try JSONDecoder.sonder.decode([Date].self, from: Data("[\"\(value)\"]".utf8))[0]
    }

    func testAcceptsEveryServerTimestampShape() throws {
        let whole = Date(timeIntervalSince1970: 1_767_323_045)
        XCTAssertEqual(try decode("2026-01-02T03:04:05Z"), whole)
        XCTAssertEqual(try decode("2026-01-01T22:04:05-05:00"), whole)
        XCTAssertEqual(try decode("2026-01-02T03:04:05.5Z").timeIntervalSince(whole), 0.5, accuracy: 0.0001)
        XCTAssertEqual(try decode("2026-01-02T03:04:05.123456789Z").timeIntervalSince(whole), 0.123456, accuracy: 0.00001)
        XCTAssertThrowsError(try decode("yesterday"))
    }

    func testKeepsOrderOfTimestampsWithinOneMillisecond() throws {
        XCTAssertLessThan(try decode("2026-01-02T03:04:05.123100Z"), try decode("2026-01-02T03:04:05.123900Z"))
    }

    /// Prints the cost of a 22,000-date library; not a pass/fail threshold.
    func testLargeLibraryDateCost() throws {
        let json = Data(("[" + (0..<22_000).map { "\"2026-01-02T03:04:05\($0 % 2 == 0 ? ".123456" : "")Z\"" }.joined(separator: ",") + "]").utf8)
        let start = ContinuousClock.now
        XCTAssertEqual(try JSONDecoder.sonder.decode([Date].self, from: json).count, 22_000)
        print("Decoded 22,000 dates in \(ContinuousClock.now - start)")
    }
}
