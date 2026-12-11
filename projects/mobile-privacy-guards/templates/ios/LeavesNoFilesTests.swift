// SPDX-License-Identifier: MIT
// TEMPLATE: not compiled or run in this repo's CI (it needs Xcode and a simulator or device).
//
// LeavesNoFilesTests proves that one action (scanning a photo, handling a shared item, exporting a report...)
// leaves nothing behind in the app's sandbox: it lists every file before, runs the action, lists again, and
// fails on any file that is new or changed.
//
// How to wire this in:
//   1. Add this file to a test target hosted in your app (or in the extension under test).
//   2. Replace `YourApp` below and fill in performActionUnderTest() with the real action, as the user would run it.
//   3. If the action can write to an App Group, add the group identifier to appGroupIdentifiers.
//   4. Add a path to ignoredPrefixes only when the SYSTEM writes it, never your code, and say why in a comment.
//   5. Run it in CI: xcodebuild test -scheme <YourScheme> -destination 'platform=iOS Simulator,name=<device>'
//      -only-testing:<YourTests>/LeavesNoFilesTests
import XCTest
@testable import YourApp

final class LeavesNoFilesTests: XCTestCase {
    /// App Group containers the action might write to, e.g. "group.example.recipes". Empty if the app has none.
    let appGroupIdentifiers: [String] = []

    /// Paths (relative to a root) that iOS itself writes. Keep this short; every entry weakens the test.
    let ignoredPrefixes: [String] = [
        "Library/Saved Application State/", // window state restoration
        "Library/SplashBoard/",             // launch-screen snapshots
        "Library/Caches/com.apple.",        // system frameworks' own caches
    ]

    /// Also fail when an existing file is modified (size or date). Turn off only with a reason.
    let failOnModifiedFiles = true

    private struct Entry: Equatable { let size: Int; let modified: Date }

    private func roots() -> [String: URL] {
        var roots = ["home": URL(fileURLWithPath: NSHomeDirectory())] // Documents, Library, tmp
        for id in appGroupIdentifiers {
            if let url = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: id) { roots["group:\(id)"] = url }
        }
        return roots
    }

    private func snapshot() throws -> [String: Entry] {
        var out: [String: Entry] = [:]
        let keys: [URLResourceKey] = [.isRegularFileKey, .fileSizeKey, .contentModificationDateKey]
        for (name, root) in roots() {
            let base = root.resolvingSymlinksInPath().path
            guard let walker = FileManager.default.enumerator(at: root, includingPropertiesForKeys: keys) else { continue }
            for case let url as URL in walker {
                let values = try url.resourceValues(forKeys: Set(keys))
                guard values.isRegularFile == true else { continue }
                var rel = url.resolvingSymlinksInPath().path
                if rel.hasPrefix(base) { rel = String(rel.dropFirst(base.count + 1)) }
                if ignoredPrefixes.contains(where: { rel.hasPrefix($0) }) { continue }
                out["\(name)/\(rel)"] = Entry(size: values.fileSize ?? -1, modified: values.contentModificationDate ?? .distantPast)
            }
        }
        return out
    }

    /// The action being proved. Run it the way the user would, with a realistic input.
    @MainActor
    private func performActionUnderTest() async throws {
        // Example: let text = try await RecipeScanner().read(UIImage(named: "sample-card", in: .main, with: nil)!)
        //          XCTAssertFalse(text.isEmpty)
        XCTFail("TEMPLATE: put the action under test in performActionUnderTest()")
    }

    func testActionLeavesNoFilesBehind() async throws {
        let before = try snapshot()
        try await performActionUnderTest()
        try await Task.sleep(nanoseconds: 500_000_000) // let deferred cleanup run, so the test is fair to the code
        let after = try snapshot()

        let added = after.keys.filter { before[$0] == nil }.sorted()
        XCTAssertEqual(added, [], "Files persist after the action")
        if failOnModifiedFiles {
            let modified = after.keys.filter { key in before[key].map { $0 != after[key] } ?? false }.sorted()
            XCTAssertEqual(modified, [], "Existing files were changed by the action")
        }
    }
}
