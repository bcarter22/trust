# Sources

sf-debug-kit was written clean-room. Its knowledge of the log format comes only from Salesforce's
public documentation, listed below. Its test logs were written by hand for this project, with
invented names (the `acme` namespace, `InvoiceService`, `Invoice__c`, IDs starting `fAk`).

**How the documentation was read.** Salesforce's documentation pages return "403 Forbidden" to
automated fetching, or render only in a browser. The facts below were taken from search-engine
results quoting these pages, and each fact is listed with the page it came from. Where the
documentation could not confirm something, the code handles it generically rather than relying on
an assumed format. Those cases are listed at the end.

## Pages used

| Page | URL | Used for |
|---|---|---|
| Debug Log Details (Salesforce Help) | https://help.salesforce.com/s/articleView?id=platform.code_debug_log_details.htm&type=5 | Line format `timestamp \| event identifier`; `HH:mm:ss.SSS` time plus nanoseconds since the request started, in parentheses; `[EXTERNAL]` when a line number can't be found; the pipe and typeRef after some events, with `__sfdc_trigger/` for triggers; the header with API version and `CATEGORY,LEVEL;` pairs; cumulative limit usage at the end of code units |
| Debug Log Levels (Salesforce Help) | https://help.salesforce.com/s/articleView?id=sf.code_setting_debug_log_levels.htm&type=5 | Log levels NONE, ERROR, WARN, INFO, DEBUG, FINE, FINER, FINEST; the fields of CODE_UNIT_STARTED, METHOD_ENTRY, CONSTRUCTOR_ENTRY, SOQL_EXECUTE_BEGIN, DML_BEGIN, EXCEPTION_THROWN, FATAL_ERROR (type, message, stack trace), USER_DEBUG (line, level, string), VARIABLE_ASSIGNMENT (line, name, value, address), CALLOUT_REQUEST (headers), CALLOUT_RESPONSE (body), VALIDATION_FAIL, VALIDATION_ERROR (message), FLOW_ELEMENT_ERROR (message, element type, element name), FLOW_ELEMENT_FAULT, FLOW_CREATE_INTERVIEW_BEGIN |
| Debug Log (Apex Developer Guide) | https://developer.salesforce.com/docs/platform/apex-dev/references/apex-dev/apex-debugging-debug-log.html | Code units (a trigger is one, a class is not); the sample nesting EXECUTION_STARTED → CODE_UNIT_STARTED → CODE_UNIT_FINISHED → EXECUTION_FINISHED; the 20 MB log size limit and truncation |
| Working with Logs in the Developer Console | https://developer.salesforce.com/docs/platform/apex-dev/references/apex-dev/apex-debugging-system-log-console.html | Event identifier format; elapsed nanoseconds; LIMIT_USAGE_FOR_NS under Apex Profiling |
| Execution Governors and Limits (Apex Developer Guide) | https://developer.salesforce.com/docs/platform/apex-dev/references/apex-dev/apex-gov-limits.html | 100 SOQL queries, 150 DML statements, 10,000 ms CPU per synchronous transaction; recursive trigger stack depth 16; 100 callouts per transaction |
| Callout Limits and Limitations | https://developer.salesforce.com/docs/platform/apex-dev/references/apex-dev/apex-callouts-timeouts.html | The 120-second cumulative callout timeout per transaction |
| sObjects That Can't Be Used Together in DML Operations | https://developer.salesforce.com/docs/platform/apex-dev/references/apex-dev/apex-dml-non-mix-sobjects.html | Mixed DML: setup objects (for example User) and non-setup objects can't be changed in one transaction; fixes |
| Error 'Mixed DML Operation' (Salesforce Help) | https://help.salesforce.com/s/articleView?id=000382600&type=1 | The MIXED_DML_OPERATION error name; running the work in a separate transaction |
| Exceeded Execution Governors Limit: Too many SOQL queries: 101 (Salesforce Help) | https://help.salesforce.com/s/articleView?id=000386220&type=1 | The `System.LimitException: Too many SOQL queries: 101` message; queries in loops as the usual cause; querying once outside the loop as the fix |
| Troubleshoot Apex CPU Time Limit Exceeded Errors (Salesforce Help) | https://help.salesforce.com/s/articleView?id=005132111&type=1 | LIMIT_USAGE_FOR_NS entries, read as "used out of maximum"; a truncated log losing CUMULATIVE_LIMIT_USAGE at its end |
| Troubleshoot Processes with Apex Debug Logs (Salesforce Help) | https://help.salesforce.com/s/articleView?id=sf.process_troubleshoot_debuglogs.htm | Flow element events in logs (FLOW_ELEMENT_BEGIN / END / DEFERRED); Workflow log level for flows |
| apex get log (Salesforce CLI Command Reference) | https://developer.salesforce.com/docs/platform/salesforce-cli-reference/guide/cli_reference_apex_get_log.html | The `sf apex get log` command and its `--log-id`, `--number` and `--target-org` flags, used by the optional `fetch` subcommand |

## Handled generically because the documentation didn't confirm the details

- **Flow interview events.** The pages confirm FLOW_CREATE_INTERVIEW_BEGIN and
  FLOW_START_INTERVIEW_END. The parser treats any matching `FLOW_*_INTERVIEW_BEGIN` / `_END` pair as a
  block, and uses the interview name only when one is present.
- **Callout status codes.** The documentation says CALLOUT_RESPONSE logs the response body, not a
  status field, so failures are found from the exception (for example a timeout) or a request with no
  response. HTTP status codes are not parsed.
- **Stack trace lines** after FATAL_ERROR are kept as evidence but never parsed. "Where" comes from the
  execution tree: the innermost method around the EXCEPTION_THROWN line, and that line's number.
- **SOQL_EXECUTE_END / DML_END fields** are not used. Only the begin lines and their pairing are.
- **Heap limits** are taken only from what the log reports. The pages differ on the synchronous heap
  figure, so none is built in.
