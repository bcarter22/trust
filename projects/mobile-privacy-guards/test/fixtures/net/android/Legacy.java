// SPDX-License-Identifier: MIT
// Fixture: each Java network API, then lines marked "trap" that only mention them.
package example.recipes.net;

import javax.net.ssl.HttpsURLConnection;
import okhttp3.OkHttpClient;
import retrofit2.Retrofit;

class Legacy {
  Object a(java.net.URL u) throws Exception { return u.openConnection(); }
  OkHttpClient client = new OkHttpClient();
  Retrofit api = new Retrofit.Builder().build();
  // trap: HttpURLConnection
  String s = "trap: OkHttpClient and Retrofit";
  String t = """
      trap: a text block that mentions HttpsURLConnection
      """;
}
