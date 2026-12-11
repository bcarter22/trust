// SPDX-License-Identifier: MIT
// Fixture: each Kotlin network API, then lines marked "trap" that only mention them.
package example.recipes.net

import java.net.HttpURLConnection
import okhttp3.OkHttpClient
import retrofit2.Retrofit

fun open(url: java.net.URL) = url.openConnection()
val client = OkHttpClient()
val api = Retrofit.Builder()
// trap: HttpURLConnection in a comment
/* trap: a nested /* OkHttpClient */ comment that still mentions Retrofit */
val s1 = "trap: HttpURLConnection, OkHttpClient and retrofit2"
val s2 = """trap: a raw string with Retrofit and okhttp3 in it"""
val s3 = "trap: ${s1.length} items, OkHttpClient"
val c = 'R' // trap: a char literal
