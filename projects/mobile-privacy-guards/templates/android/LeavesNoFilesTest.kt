// SPDX-License-Identifier: MIT
// TEMPLATE: not compiled or run in this repo's CI (it needs an emulator or device).
//
// LeavesNoFilesTest proves that one action (scanning a photo, handling a shared item, exporting a report...)
// leaves nothing behind in the app's storage: it lists every file before, runs the action, lists again, and
// fails on any file that is new or changed.
//
// How to wire this in:
//   1. Put this file in app/src/androidTest/java/<your package>/ and set the package line below.
//   2. Make sure app/build.gradle(.kts) has androidTestImplementation("androidx.test.ext:junit:<version>")
//      and testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner".
//   3. Fill in performActionUnderTest() with the real action, as the user would run it.
//   4. Add a path to IGNORED only when the SYSTEM writes it (ART, WebView), never your code, and say why.
//   5. Run it in CI on an emulator: ./gradlew connectedDebugAndroidTest
//      -Pandroid.testInstrumentationRunnerArguments.class=<your package>.LeavesNoFilesTest
package com.example.yourapp

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

@RunWith(AndroidJUnit4::class)
class LeavesNoFilesTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    /** Paths (relative to a root) that Android itself writes. Keep this short; every entry weakens the test. */
    private val IGNORED = listOf(
        "data/code_cache/",   // ART's compiled-code cache
        "data/app_webview/",  // WebView's own profile, if the app has a WebView
        "data/cache/WebView/",
    )

    /** Also fail when an existing file is modified (size or date). Turn off only with a reason. */
    private val failOnModifiedFiles = true

    private data class Entry(val size: Long, val modified: Long)

    /** Internal storage (files, cache, databases, shared_prefs, no_backup) plus the app's external folders. */
    private fun roots(): Map<String, File> = buildMap {
        put("data", context.dataDir)
        context.getExternalFilesDir(null)?.let { put("external-files", it) }
        context.externalCacheDir?.let { put("external-cache", it) }
    }

    private fun snapshot(): Map<String, Entry> = buildMap {
        for ((name, root) in roots()) {
            root.walkTopDown().filter { it.isFile }.forEach { f ->
                val rel = "$name/" + f.relativeTo(root).invariantSeparatorsPath
                if (IGNORED.none { rel.startsWith(it) }) put(rel, Entry(f.length(), f.lastModified()))
            }
        }
    }

    /** The action being proved. Run it the way the user would, with a realistic input. */
    private fun performActionUnderTest() {
        // Example: val text = RecipeScanner(context).read(sampleBitmap())
        //          assertTrue(text.isNotEmpty())
        fail("TEMPLATE: put the action under test in performActionUnderTest()")
    }

    @Test
    fun actionLeavesNoFilesBehind() {
        val before = snapshot()
        performActionUnderTest()
        Thread.sleep(500) // let deferred cleanup run, so the test is fair to the code
        val after = snapshot()

        assertEquals("Files persist after the action", emptyList<String>(), (after.keys - before.keys).sorted())
        if (failOnModifiedFiles) {
            val modified = after.filter { (k, v) -> before[k]?.let { it != v } ?: false }.keys.sorted()
            assertEquals("Existing files were changed by the action", emptyList<String>(), modified)
        }
    }
}
