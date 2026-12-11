// SPDX-License-Identifier: MIT
// Fixture: each Swift network API, then lines marked "trap" that only mention them.
import Foundation
import Network

let task = URLSession.shared.dataTask(with: URL(string: "https://example.invalid")!)
let conn = NWConnection(host: "example.invalid", port: 443, using: .tls)
let size = "bytes: \(URLSession.shared.configuration.timeoutIntervalForRequest)"
// trap: URLSession in a comment
/* trap: a nested /* NWConnection */ comment with URLSession */
let s1 = "trap: URLSession and NWConnection"
let s2 = #"trap: a raw "URLSession" string"#
let s3 = """
trap: a multi-line string that says NWConnection
"""
