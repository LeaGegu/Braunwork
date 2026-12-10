# SHELVED — P1/P2 Windows Process Experiment Plan, Revision 9 (archived 2026-12-10)

> **Status: SHELVED, not executed, not accepted.** Archived unchanged on 2026-12-10 from the review
> conversation (it was never stored in the repository before). Under decision D-1 (owner, 2026-12-10;
> see PROJECT_DECISIONS.md and backend/test-db/w1/README.md, "Final G3 verdict, fail-safe model and
> acceptance") the P1/P2 experiments are no longer required. Nothing in this plan was ever run, and no
> script it describes exists. Kept only as a record, in case the fail-safe model is reconsidered.

---

Written for: Arvin and ChatGPT, as independent reviewers of Revision 9.

**What I used for this revision:** only the Revision 8 text in this conversation. I opened no files, ran no commands, made no fetches, inspected no processes or services, and did no Git operations. G16 is still only a design specification. It has not been verified as a timeout mechanism.

---

# P1/P2 Windows Process Experiment Plan — Braunwork `offline-db-session` safety harness (Revision 9)

**Status: DRAFT for documentation review only. Revision 9 is not accepted.**
- Script-text review: NOT AUTHORIZED.
- Script writing: NOT AUTHORIZED.
- Experiments, probes, and commands: NOT AUTHORIZED.
- P1/P2 execution: NOT AUTHORIZED.
- G3: NOT APPROVED.
- Session 3: UNAUTHORIZED.
- G4: UNAUTHORIZED.
- P1/P2 results must never be represented as evidence for P3.

The Revision 8 → Revision 9 change log, the register changes and the list of remaining limitations follow the document.

## 0. Scope and non-goals

**In scope**
- **P1:** does the watchdog survive the session's unexpected death, and does each side detect the other's failure?
- **P2:** does a watchdog-owned Job Object contain the descendants this plan can discover?

**Out of scope, and not permitted**
- **P3.** P1 and P2 results are never evidence for P3.
- Any database, Supabase, Docker (CLI or daemon), PostgreSQL, SQL, the shared database, or project services.
- The real `run.mjs`, `w1tests.mjs`, `stack.w1db.js`, or any project test.
- Building the proposed Job Object helper or step gate.
- Any change to Braunwork files or settings.
- Stopping any Claude Code background task.
- Any production-harness design decision.

## 1. Facts and models

### 1.1 Code facts [CODE]

These are carried over from earlier revisions. They were not re-inspected for Revision 9.

- **Watchdog start.** Non-detached, `stdio: 'ignore'`, `windowsHide: true` (`run.mjs:329-330`).
- **The session's view of the watchdog.**
  - The `exit` event (`run.mjs:331-332`).
  - A heartbeat age above 15 s (`WD_MAX_AGE_MS`, `run.mjs:336`).
  - The in-process guard checks every 5 s, but only while the event loop is free.
- **The watchdog's view of the session.**
  - It checks `isAlive(process.ppid)` (`run.mjs:524, 531`), which uses `process.kill(pid, 0)` (`run.mjs:431`).
  - It writes its heartbeat through a `.tmp` file and a rename every 1 s (`run.mjs:538-543`).
  - The session writes **no** heartbeat.
- **Step start.** Non-detached, `stdio` pipes plus IPC (`w1tests.mjs:640-642`).
  - Regular steps: `node --test --test-concurrency=1 --test-reporter=tap <file>` (`:269`).
  - Stack step: adds `--test-isolation=none` (`:271`).

### 1.2 Node v26.13.0 / bundled libuv 1.52.1 (VERIFIED from source in earlier rounds, unless marked)

1. **Option mapping** (`lib/internal/child_process.js` `spawnFlags`; `src/process_wrap.cc` `Spawn`): `detached` → `UV_PROCESS_DETACHED`; `windowsHide` → `UV_PROCESS_WINDOWS_HIDE`.
2. **L(P) is created lazily**, inside `uv_spawn`'s non-detached branch through `uv_once`, at P's **first non-detached spawn**.
3. **How L(P) is set up** (`uv__init_global_job_handle`):
   - `CreateJobObjectW` with `bInheritHandle = FALSE` and no name.
   - Flags `BREAKAWAY_OK | SILENT_BREAKAWAY_OK | DIE_ON_UNHANDLED_EXCEPTION | KILL_ON_JOB_CLOSE` = `0x3C00`.
4. **The parent assigns itself:** `AssignProcessToJobObject(uv_global_job_handle_, GetCurrentProcess())`. `ERROR_ACCESS_DENIED` is ignored; any other error is fatal (`uv_fatal_error`).
5. **Non-detached children** are created without `CREATE_SUSPENDED`, then assigned to L(P) before `uv_spawn` returns. Access denied is ignored; other errors are fatal.
6. **Detached children** get `DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_SUSPENDED`. They are never assigned to L(P), and are resumed after the assignment step.
7. **No `CREATE_BREAKAWAY_FROM_JOB`** in `process.c`. A source comment says it is deliberately not set.
8. **The job handle in `process.c`.** There is no `CloseHandle` or `DuplicateHandle` on it. Other Node or libuv files were **not** searched (UNVERIFIED).
9. **`windowsHide`.** `SW_HIDE` is always set. `CREATE_NO_WINDOW` is set only if no stdio entry is `UV_INHERIT_FD`.
10. **Process-checking helpers.**
    - `uv_os_getppid` (bundled `util.c`) returns `InheritedFromUniqueProcessId`, or −1 on failure.
    - `uv_kill` with signal 0 (`process.c`): `OpenProcess(PROCESS_TERMINATE | PROCESS_QUERY_INFORMATION | SYNCHRONIZE)`, then `GetExitCodeProcess == STILL_ACTIVE`, then a zero-timeout wait.
    - How Node's `process.ppid` and `process.kill` map to these functions: **UNVERIFIED**.
11. **The child's process handle in the parent** (`process.c`, `lib/internal/child_process.js`):
    - `uv_spawn` stores `process->process_handle = info.hProcess` and closes only `info.hThread`.
    - The **only** `CloseHandle(process->process_handle)` in `process.c` is in `uv__process_endgame`. It runs after `uv__process_close` has marked the handle as closing.
    - `exit_wait_callback` and `uv__process_proc_exit` do **not** close it.
    - Node's `onexit` handler calls `this._handle.close()` unconditionally on every exit.
    - **Conclusion:** a Node parent holds its child's process handle at least from spawn until its event loop has processed the child's exit and completed the close path.
    - **UNVERIFIED:** the dispatch from `uv_close` to `uv__process_close` (libuv core, not fetched), and **when** the close completes.

### 1.3 Documented Windows rules (exact sources and headings in Appendix S)

**Termination and handles**
- **T1.** "While open handles to kernel objects are closed automatically when a process terminates, the objects themselves exist until all open handles to them are closed." Also: "When the system is terminating a process, it does not terminate any child processes that the process has created." (S-11, intro text)
- **T2.** "When a process terminates itself, TerminateProcess stops execution of the calling thread and does not return. Otherwise, TerminateProcess is asynchronous; it initiates termination and returns immediately. If you need to be sure the process has terminated, call the WaitForSingleObject function with a handle to the process." (S-12, Remarks)
  - This plan only ever terminates **other** processes, so the asynchronous case applies.
  - Whether a process's handles are already closed when its process object becomes signalled is **not stated** (U16).
- **T3.** "The job is destroyed when its last handle has been closed and all associated processes have been terminated. However, if the job has the JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE flag specified, closing the last job object handle terminates all associated processes… If a nested job has the JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE flag specified, closing the last job object handle terminates all processes associated with the job and its child jobs in the hierarchy." (S-2, "Managing Job Objects")
- **T4.** "When a job in a job hierarchy is terminated, the system terminates processes in that job and all of its child jobs, starting with the child job at the bottom of the hierarchy." (S-1, "Termination of Nested Jobs")
- **T5.** "Only named job objects can be opened." (S-2, "Managing Job Objects"). `CloseHandle`: "After the last handle to an object is closed, the object is removed from the system." (S-13, Remarks)

**Association and accounting**
- **J1. Default association and permanence.**
  - Windows 8 and later: "By default, all child processes are associated with the immediate job and every job in the parent job chain." (S-7, Remarks)
  - "(Child processes created using Win32_Process.Create are not associated with the job.)" (S-2, "Managing Processes in Jobs")
  - "After a process is associated with a job, the association cannot be broken." (S-2, "Creating Jobs")
  - "A process can be associated with more than one job in a hierarchy of nested jobs." (S-2, "Creating Jobs")
- **J2. Nesting and ordering.**
  - "If a process that is already in a job is added to another job, the jobs are nested by default if the system can form a valid job hierarchy…" (S-1, "Nested Job Hierarchies")
  - Ordering: "first assign all processes to the job at the root of the hierarchy, then…" (S-1, "Creating a Nested Job Hierarchy")
  - Assignment of a process already in a job: "the job specified by hJob must be empty or it must be in the hierarchy of nested jobs to which the process already belongs, and it cannot have UI limits set" (S-7, Parameters > `hProcess`)
- **J3. The process ID list.**
  - "If the job is nested, the process identifier list consists of all processes associated with the job and its child jobs." (S-5, intro text)
  - `NumberOfProcessIdsInList`: "If this number is less than NumberOfAssignedProcesses, increase the size of the buffer to accommodate the complete list." (S-5, Members)
- **J4. Accounting.**
  - `ActiveProcesses`: "When the terminated process exits and all references to the process are released, this value is decremented." (S-6, Members)
  - `TotalProcesses`: "The total number of processes associated with the job during its lifetime, including those that have terminated." (S-6, Members)
  - Aggregation: "If the job object is nested, accounting information for each child job is aggregated in its parent job." (S-2, "Resource Accounting for Jobs"). Also: "Resource accounting information for a nested job describes the usage of every process associated with that job, including processes in child jobs." (S-1, "Resource Accounting for Nested Jobs")
  - S-3 Remarks ("If the limit is exceeded, the system decrements the active process count only when…") applies only when a limit is exceeded. It is **not** used for the general rule.
  - **Not stated:** how `TotalProcesses` counts a process that is associated with J first and with a child job of J later (U21).
- **J5. Querying jobs.**
  - `QueryInformationJobObject` with `hJob` NULL: "If the job is nested, the immediate job of the calling process is used." (S-8, Parameters > `hJob`)
  - `IsProcessInJob`: "If this parameter is NULL, the function tests if the process is running under any job." (S-9, Parameters > `JobHandle`). Its nested semantics for a non-NULL job are **not stated** (U2).

**Breakaway (quoted exactly)**
- **B1.** Process Creation Flags, `CREATE_BREAKAWAY_FROM_JOB` (0x01000000): "The child processes of a process associated with a job are not associated with the job. If the calling process is not associated with a job, this constant has no effect. If the calling process is associated with a job, the job must set the JOB_OBJECT_LIMIT_BREAKAWAY_OK limit." (S-4, "Flags" table)
  - No error code is stated, and nested jobs are not mentioned.
  - The words "job" and "breakaway" do not appear on the `CreateProcessW` page (S-23).
- **B2.** `JOB_OBJECT_LIMIT_BREAKAWAY_OK` (0x00000800): "If any process associated with the job creates a child process using the CREATE_BREAKAWAY_FROM_JOB flag while this limit is in effect, the child process is not associated with the job." (S-3, Members > `LimitFlags` table). No nested-job text.
- **B3.** `JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK` (0x00001000): "Allows any process associated with the job to create child processes that are not associated with the job. If the job is nested and its immediate job object allows breakaway, the child process breaks away from the immediate job object and from each job in the parent job chain, moving up the hierarchy until it reaches a job that does not permit breakaway. If the immediate job object does not allow breakaway, the child process does not break away even if jobs in its parent job chain allow it." (S-3, Members > `LimitFlags` table)
- **B4.** "When processes are implicitly associated with a job during process creation, a child process is associated with every job in the job chain of its parent process. If the immediate job object allows breakaway, the child process breaks away from the immediate job object and from each job in the parent job chain…" (S-1, "Creating a Nested Job Hierarchy")
  - Also: "If the job is nested, the breakaway settings of parent jobs in the hierarchy affect whether child processes are associated with another job in the hierarchy." (S-2, "Managing Processes in Jobs")

**What the breakaway documentation does not state (UNVERIFIED; U1, U14)**
- which flag counts as "permit breakaway" for a **parent** job in the chain;
- whether the B3/B4 chain rule governs **explicit** `CREATE_BREAKAWAY_FROM_JOB`;
- which job "the job" in B1 means in a nested chain;
- what `CreateProcess` returns when breakaway is not permitted.

**Outer jobs (A-2).**
- This plan holds no handle to any outer job, and unnamed jobs cannot be opened (T5).
- So all the plan can learn about outer jobs is whether a process is in *any* job, plus everything about its **immediate** job.
- Outer-job limits are UNKNOWN **to this plan**; they are not unreadable in general.

### 1.4 Predictions (predictions only; L(X) always means "a job consistent with L(X)")

- **N1.** After P's first non-detached spawn, P is in L(P), unless its self-assignment was silently denied.
  - P's later children are created while P's immediate job permits silent breakaway (B3). So at creation they are not in L(P), and they may also be outside some outer jobs (U1).
  - Non-detached children are then assigned to L(P); detached children are not.
- **N2.** A detached child spawned **before** P's first non-detached spawn inherits P's jobs at that moment (J1), unless P's immediate job then permits silent breakaway.
- **N3.** If a non-detached child broke away beyond L(P)'s parent jobs, whether its assignment into L(P) succeeds is UNVERIFIED (A-31). Access denied → the child is silently outside L(P). Any other error → P aborts.
- **N4.** Once T is in J (which has no breakaway flags), T's later children break away from L(T) and stop at J (B3: J does not permit breakaway).
  - All of T's descendants therefore stay in J, either directly or in a child job of J.
  - The grandchild assignment is subject to A-31.
- **N5 / N6.** When a Node process X terminates, **all of X's open handles are closed** (T1), including its handle to L(X).
  - Kill-on-close of L(X) fires **only if that was the last handle** (T3).
  - Holders, known and unknown:
    - X's own libuv handle, which is not inheritable (§1.2 item 3) and not duplicated in `process.c` (§1.2 item 8);
    - any other code inside X duplicating it: UNVERIFIED;
    - other processes, only through duplication, because L(X) is unnamed (T5). That needs `PROCESS_DUP_HANDLE` on X (S-17). Third parties such as security software: **unknown**.
  - **If** X held the last handle, closing it terminates every process in L(X) **and in its child jobs** (T3, T4).
  - **If not**, X's exit terminates nothing in L(X), and L(X) continues to exist (T1). T1 also says terminating X does not itself terminate X's children.
  - Every kill-on-close prediction in this plan therefore carries the condition "if the terminating process held the last handle".

## 2. Global safety rules

| ID | Rule |
|---|---|
| G1 | **Location.** Only `…\scratchpad\p1p2\<expId>-<runId>\`, which is also every working directory. Never the repository. |
| G2 | **Throwaway programs only.** <br>(a) Node scripts run by the installed `node.exe` (path and SHA-256 recorded). <br>(b) PowerShell scripts that load a **precompiled** C# DLL (`Add-Type -Path`). Compilation is a separate preparation step, approved as part of script writing and run before and outside any measured tree. The DLL's SHA-256 is reviewed and recorded. No source compilation during experiments. <br>Everything is deleted after the series and never copied into the project. |
| G3 | **Marker.** `BWX-<expId>-<runId16hex>-<role>` on every throwaway command line. For the `node --test` runner, the marker is in the test-file path. Each process's first action writes its role file. |
| G4 | **Observer and acknowledgement gate.** <br>- The observer is a background PowerShell tool command, never a descendant of any test process, started before every experiment. <br>- It verifies marked processes under §3.3, holds H-ID until stage R2, and writes `ack-<role>`. <br>- Marked processes wait up to 10 s for their ack before acting; otherwise they exit with code 9. <br>- No reliance on PIDs not being reused. |
| G4a | **Handle classes** (table below). <br>- One purpose per handle. Extra handles are tied to H-ID with `CompareObjectHandles` (S-16). <br>- Any open, compare or duplicate failure, or access denial → INCONCLUSIVE. <br>- No fallback: no wider rights, elevation, `SeDebugPrivilege`, `taskkill`, `Stop-Process` or WMI `Terminate`. |
| G5 | **Termination.** Only verified processes, and only through procedure X-T (§3.5) or through `TerminateJobObject` on J. Never by name or image. |
| G6 | **Timing (revised).** Full text below the G16 entry in this table. In short: <br>- a 90 s in-process self-expiry backstop; <br>- the planned step at most 60 s after the earliest start; <br>- a **measurement limit** of 150 s before cleanup; <br>- a separate **cleanup allowance** of 90 s; <br>- both limits are **supervisor-checked and conditional**. Neither is a hard deadline. |
| G7 | **Size and quiet.** <br>- At most 10 marked processes. <br>- More than 5 verified-unmarked processes → INCONCLUSIVE. <br>- No sockets or listeners. <br>- No printing of environment variables. <br>- No reading of `.env` or project files. |
| G8 | **No unrelated data.** Marker- and parent-filtered WMI queries. Host-job lists keep counts only. Optional M3 has its own rules (§3.6). |
| G9 | **Preconditions, checked read-only every time; no Docker CLI or daemon interaction.** <br>(a) No `node.exe` matching `offline-db-session` and `run.mjs`. <br>(b) No listener or endpoint on ports 54321–54327. <br>(c) At least 2 GB free RAM. <br>(d) No other P1/P2 experiment running. |
| G10 | **Stop and dependency rule.** <br>(a) **Whole series stops** on any of: INCONCLUSIVE (including labelled INCONCLUSIVE outcomes and "CLEANUP NOT DEMONSTRATED"); PREMISE NOT MET; H1a NOT SUPPORTED; H1a UNDETERMINED; cleanup UNVERIFIED. <br>(b) A FAIL stops its branch. "Its branch" means every experiment that requires that experiment's PASS, plus every experiment that would reach its prerequisite through it (see (c)). The only departures after a FAIL are the exceptions that name a FAIL: **E4** (P2-8 after P2-3 FAIL) and **E6** (P2-3 after P2-1 FAIL). Each needs its own written reviewer decision. <br>(c) An experiment starts only when each prerequisite has reached the **specific result in §6**. An experiment with alternative prerequisites (P2-4) depends only on the alternative actually used, and uses only a start mode whose experiment passed. <br>(d) Departures only through E1–E6. Each needs a separate written reviewer decision made after the report, plus the experiment's own approval. A written decision is also the only way to continue after a G10(a) stop. The decision must name every experiment it allows. <br>(e) No retry and no workaround. <br>(f) A FAIL whose cleanup status is UNVERIFIED also stops the whole series (V-4). |
| G11 | **Cleanup status** comes only from §3.5 stage V. <br>- The verdict–cleanup coupling rules V-1 to V-5 (§3.5) apply to every outcome. <br>- VERIFIED is possible only where stage S is possible and SETTLED. <br>- Every cleanup report includes the §3.4 limits sentence word for word and, where applicable, the §3.5 EXITS CONFIRMED scope sentence. |
| G12 | **Approvals and order.** One approval per experiment ID. One experiment at a time, in the **binding order of §6**, with a report after each. |
| G13 | **INCONCLUSIVE whenever a result depends on:** <br>- UNKNOWN or INACCESSIBLE job information; <br>- limits not established; <br>- a missing or unverified handle, or exit code 9; <br>- an access failure, including a failed M2 reading; <br>- an incomplete list; <br>- an M2 or M3 disagreement (Rule M); <br>- an unproven identity; <br>- an unverifiable unmarked process; <br>- a `TotalProcesses` mismatch; <br>- a reading not taken at a quiet moment; <br>- an early self-expiry; <br>- a fatal libuv abort in a member; <br>- a death or difference that an unknown outer job or host command teardown could explain; <br>- an AMBIGUOUS or UNSETTLED settlement; <br>- a `CreateProcess` failure whose cause is not positively established; <br>- a survival that a late, unknown job handle could explain; <br>- a procedure deviation; <br>- an outcome combination the experiment does not define; <br>- an UNRESPONSIVE operation, a supervisor stall, or an unresponsive holder (G16); <br>- **(new)** reaching the measurement limit or exceeding the cleanup allowance (G6). |
| G14 | **Duplicates (optional M3 only).** <br>- `JOB_OBJECT_QUERY`, options 0. <br>- `DUPLICATE_CLOSE_SOURCE` and `DUPLICATE_SAME_ACCESS` forbidden. <br>- Closed, and the close confirmed, before any termination step. <br>- A failed close → INCONCLUSIVE. |
| G15 | **Host separation.** <br>- No process started directly by a host process (the Bash tool shell, the PowerShell tool host, Claude Code) may be assigned to J. <br>- J's only directly assigned process is T, whose parent is a throwaway starter. <br>- Handles that host processes hold to their direct children cannot be released or evidenced (stage R0). |
| G16 | **Bounded operations** (observer, `jobholder`, `jobinfo`, `jobhandles`). **An UNVERIFIED design specification, not a verified timeout mechanism.** Full text below. |

**G6 — Timing (full text; revised)**

- **(a) Run start T0.** T0 is the observer's start record, written before any throwaway process starts. All limits below are measured by the observer's supervisor from T0 or from the start of cleanup.
- **(b) Self-expiry (backstop only).**
  - Every throwaway process expires 90 s after its own start. This is an in-process mechanism with the limits in G16(j).
  - It is never cleanup evidence by itself; an exit counts only when confirmed through H-ID.
  - Any self-expiry before the planned step → INCONCLUSIVE.
- **(c) Planned step.** The planned step happens at most 60 s after the earliest start of any process it measures.
- **(d) Measurement limit: 150 s from T0.**
  - **Covers:** everything **before cleanup begins**, namely spawning, measurement, the planned step and the observation windows.
  - **Does not cover:** stages X, R and S, or the final scans. Revision 8's statement that "stages X and R count toward the 150 s" is withdrawn, because it contradicted starting cleanup when the limit expires.
- **(e) When cleanup begins.** Cleanup begins at the **earlier** of:
  - the normal end of the measurement phase; or
  - the supervisor acting on an expired measurement limit.

  On an expired limit, the supervisor records "MEASUREMENT LIMIT REACHED" and the result is INCONCLUSIVE. It then has the holder call `TerminateJobObject` (P2), ends live verified processes through X-T, and runs §3.5.
- **(f) Cleanup allowance: 90 s from the start of cleanup.**
  - It is separate from the measurement limit and covers stages X, R and S and the final scans.
  - If the allowance is exceeded, the supervisor:
    - appends an interim record, "CLEANUP ALLOWANCE EXCEEDED";
    - sets Stage V to **UNVERIFIED (final)**;
    - continues the remaining cleanup steps exactly as specified. Each process still gets at most one X-T attempt, and nothing is retried. The steps are recorded, but they **never change the status**.
  - The verdict is INCONCLUSIVE, unless a FAIL or a labelled outcome was already recorded; those stand, with cleanup UNVERIFIED (V-4).
  - Whether 90 s is enough for the worst-case cleanup is not established (U26).
- **(g) Conditional enforcement (both limits).**
  - The supervisor compares the clock with each limit only:
    - before starting an operation; and
    - between wait slices (at most every 1 s, G16(a)).
  - It cannot interrupt an operation that is already running. A limit noticed during a wait takes effect when that operation completes or reaches its own deadline (at most 10 s).
  - So, **while the supervisor is responsive**, an action may lag a limit by up to about 10 s.
  - **If the supervisor is blocked, neither limit is acted on at all** (U23). This case is detected only by G16(f) or G16(g), and the result is then INCONCLUSIVE with cleanup UNVERIFIED.
  - Neither limit is a hard deadline, and this plan does not claim one.
- **(h) Lost observer.** If the observer is lost, or its supervisor stalls (G16(f), G16(g)): cleanup UNVERIFIED; stop.

**Handle classes (G4a)**

| Handle | Holder | Rights | Use |
|---|---|---|---|
| H-ID | observer | `PROCESS_QUERY_LIMITED_INFORMATION \| SYNCHRONIZE` | Identity, waiting, exit code, M1 (S-18, S-22, S-9) |
| H-TERM | observer | `PROCESS_TERMINATE` | One termination, in procedure X-T only. Opened just before use (for the P2-6 holder crash: just before the final M5 request, §5 P2-6), tied to H-ID, closed straight after. Not opened if H-ID has already signalled. |
| H-TGT | holder, probes | `PROCESS_QUERY_LIMITED_INFORMATION` | Identity, M2 |
| H-ASSIGN | holder | `PROCESS_SET_QUOTA \| PROCESS_TERMINATE` | Only `AssignProcessToJobObject(J, T)` (S-7). Tied to H-TGT; closed straight after. |
| H-DUP | `jobhandles` (optional M3) | `PROCESS_DUP_HANDLE` | **Full control of P**, not minimal: S-18 says it can be used to get "a handle that has maximum access to process B". Used on a verified throwaway P only. |
| J handle | holder | its own creation handle | M5, M6, LIST-J, `TerminateJobObject`. Never duplicated. It is the only handle to J **known to** the plan. |

**Exceptions (each needs a separate written reviewer decision that names every experiment it allows, plus each experiment's own approval)**

| ID | Exception | Allows |
|---|---|---|
| E1 | P1-3 after P1-2 ended INCONCLUSIVE "KILL-ON-CLOSE NOT OBSERVED". | P1-3; P1-5A only if the decision names it |
| E2 | P1-5A case (b) alone, in the P1-2 topology, when P1-3 variant a did not PASS. Requires P1-2 PASS. | P1-5A case (b) only |
| E3 | P2-3 after P2-1 ended INCONCLUSIVE or PREMISE NOT MET. Not allowed if the cause is a method P2-3 also uses. | P2-3; then P2-4 **in P2-3's start mode only**, if P2-3 PASS and the decision names P2-4. Nothing else. |
| E4 | P2-8 when P2-1 PASS and P2-3 FAIL. | P2-8 only |
| E5 | Bringing the proposed P2-5′ into the sequence, after the documentation change itself has been reviewed. | P2-5′ only |
| E6 | **P2-3 after P2-1 FAIL.** <br>**Conditions:** <br>- P2-1's FAIL is a Rule O omission finding, a stage X survivor finding, or a stage S UNSETTLED-SURVIVOR finding; <br>- P2-1's Stage V = VERIFIED (a FAIL with UNVERIFIED cleanup has already stopped the whole series under G10(f), and E6 does not reopen it); <br>- the decision states that the P2-1 FAIL stands and is reported unchanged. <br>**Rationale:** <br>- P2-3 uses the non-detached start mode, which matches how the real harness starts steps (§1.1, `w1tests.mjs:640-642`). Whether containment differs in that mode is a separate question for the reviewers' later harness decisions. <br>- A Rule O FAIL is a definite reading, not a method failure, so the methods P2-3 shares with P2-1 produced usable results. <br>- E6 never softens, re-interprets or overrides the P2-1 FAIL. | P2-3; then P2-4 **in P2-3's start mode only**, if P2-3 PASS and the decision names P2-4. **Not** P2-6, P2-7, P2-8 or P2-2. |

**G16 — Bounded operations (full text)**

> **Status of G16.** G16 is an **unverified design specification**, not a verified timeout mechanism.
> - No documentation consulted shows that this structure enforces its deadlines (A-43).
> - No documentation consulted states an upper duration bound for the calls it wraps (A-44).
> - Nothing about it has been tested at runtime.
>
> It describes how the throwaway tools are to be written, and what is recorded and concluded when a deadline passes.

- **(a) Structure.**
  - Each DLL tool (the observer, `jobholder`, `jobinfo`, `jobhandles`) runs one **supervisor thread**.
  - Every call that is not itself a bounded wait runs on a separate **worker thread**, one operation per worker. This includes:
    - WMI queries;
    - job queries (LIST-J, M2, M4, M6, SV);
    - NT queries (M5, M3);
    - `OpenProcess`, `CompareObjectHandles`, `TerminateProcess`, `TerminateJobObject`, `AssignProcessToJobObject`, `CloseHandle`;
    - reads of other tools' record files.
  - The supervisor only:
    - starts workers;
    - waits on them **in slices of at most 1 s** until the operation finishes or its deadline passes;
    - between slices, appends a timestamped heartbeat line to its already-open log and checks the G6 limits;
    - reads results and appends records.
  - **No same-thread timer is relied on to interrupt a synchronous blocking call.**
- **(b) Deadlines.**
  - Every worker operation has a 10 s deadline.
  - Waits on H-ID in stage X and X-T are bounded waits with their own stated limit (10 s), carried out in the same 1 s slices.
- **(c) Unresponsive operation.** At the deadline the supervisor records **UNRESPONSIVE**, with the operation, target role, start time and deadline.
  - The worker is **never** terminated, interrupted or signalled.
  - No other thread closes, reuses or duplicates a handle that the worker is using.
  - A result that arrives later is recorded as "late" and is never used for a verdict or a cleanup status.
- **(d) Consequences.**
  - The experiment result is INCONCLUSIVE (G13).
  - The supervisor goes on to cleanup, using fresh workers with their own deadlines.
  - **Cleanup is UNVERIFIED** if any of these happen:
    - an operation in stage X, R or S, or in the final scans, is UNRESPONSIVE;
    - a handle that stage R2 must close is in use by an unresponsive worker;
    - the cleanup allowance is exceeded (G6(f));
    - a G6 limit could not be acted on;
    - the supervisor stalled (f), or the observer was lost (g).
- **(e) Time limits.** The measurement limit and the cleanup allowance are acted on only as described in G6(g): conditionally, between slices or operations, never by interruption, and not at all while the supervisor is blocked.
- **(f) Supervisor stall.**
  - A **monitor thread** in the same process checks every 1 s that the supervisor has appended a heartbeat or record within the last 20 s.
  - On a stall it appends "SUPERVISOR STALLED" once and stops checking.
  - It never terminates, signals or waits on any process, and performs no cleanup action.
  - A stall counts as "observer lost" (G6(h)): cleanup UNVERIFIED; stop.
  - If the whole process stops making progress, the monitor cannot write either; (g) applies.
- **(g) Operator rule.**
  - Reports are assembled from the scratchpad files after the run.
  - If the observer's final record is missing at **T0 + 270 s** (150 s measurement limit + 90 s cleanup allowance + a 30 s margin), the run is recorded as "observer lost": cleanup UNVERIFIED; stop.
  - Records that arrive later are kept as "late" and never change the status.
  - **The operator terminates nothing.** This plan has no route for ending a stuck observer (U24, Q-R19), and none is introduced here.
- **(h) Holder supervision (P2).**
  - The observer treats a holder heartbeat older than 5 s, or a holder UNRESPONSIVE record, as "holder unresponsive". Result: INCONCLUSIVE.
  - The observer then ends J's verified members through X-T (descendants first), then the holder through X-T.
  - After the holder ends, no known or accessible handle to J remains, so stage S is impossible:
    - in V-1 runs the cleanup status is UNVERIFIED;
    - for P2-6, see V-2.
- **(i) `jobinfo`.**
  - An UNRESPONSIVE operation inside `jobinfo` makes its reading INCONCLUSIVE.
  - The observer ends `jobinfo` through X-T at the planned end, if it has not exited.
- **(j) Not established by documentation.** None of the following is shown:
  - that worker threads, sliced bounded waits and the monitor thread behave as specified (A-43);
  - that any Win32, NT or WMI call used here has an upper duration bound (A-44);
  - that a worker blocked inside a call does not delay its own process's exit, its self-expiry, or its termination by X-T (U25).

  Node throwaways self-expire through event-loop timers, which work only while the loop is free. Their hang cases are bounded by design. **An exit counts for stage X only when confirmed through H-ID, whatever caused it.**

## 3. Measurement, identity, discovery, cleanup

### 3.1 Evidence

| Code | Role | Method |
|---|---|---|
| LIST-J | **Primary for J** | The holder reads J's process ID list and accounting under rule L. The list includes child jobs (S-5, S-6). |
| SV | **Primary for the immediate job of a non-detached sibling** | `QueryInformationJobObject(NULL, …)` by a `jobinfo` child (S-8), read twice, after `spawn-returned-*` |
| M1 | Standalone | `IsProcessInJob(H-ID, NULL)` (S-9) |
| M2 | **Secondary. Never needed as corroboration; can only make a result INCONCLUSIVE** (Rule M) | `IsProcessInJob(H-TGT, J)`; nested semantics unknown (U2) |
| M3 | Optional, separate approval | §3.6 |
| M4 | Self-view | A process's own immediate job |
| M5 | Handle count | `NtQueryObject(ObjectBasicInformation)`, `HandleCount` member (S-15; S-14c Remarks). The API "may be changed or removed from Windows without further notice" (S-14c). |
| M6 | Limits through a held handle | `QueryInformationJobObject(handle, ExtendedLimitInformation)` |

All of these run under G16.

**Attribution caveat.**
- An SV or M4 result that matches the model is **model-consistent**; it does not uniquely identify the job.
- Every conclusion that names L(X) or "J-consistent" carries this caveat.

**Unreachable outcomes**
- **P1-2 FAIL and P2-6 FAIL** would need proof that no other handle to the job existed when the last **known** handle closed. No documented interface available to this plan provides that:
  - M5 cannot be read at that instant;
  - after the crash or kill, **no handle known to or accessible by the plan remains**. An unknown third-party handle cannot be excluded (U8, R3);
  - unnamed jobs cannot be opened (T5).
- **P1-3 FAIL** would need host command teardown to be excluded, and no documented means exists (U19).
- In each case the unexpected outcome is reported as INCONCLUSIVE with an explicit label, so its safety relevance is not lost, and the series stops.

### 3.2 Rules L, O and M

**Rule L (reading J)**
1. **Complete:** the call succeeds with a buffer of at least 64 entries, **and** `NumberOfProcessIdsInList == NumberOfAssignedProcesses` (S-5).
2. **Mapping during live phases:** each listed PID maps to a live, verified member of V (§3.3), or goes through §3.4.
3. **Count comparison:** `ActiveProcesses` is compared with the list count only at quiet moments **before any member of that job has exited** (J4; U3).
4. **Lifetime count:** `TotalProcesses` must equal the number of distinct verified members over the job's lifetime. This may fail closed systematically if counting differs (U21).

**Rule O (omission finding)**

A finding "m was outside J" is made only if **all** of these hold:
1. m is a verified member of V (§3.3, §3.4) and a descendant of T through verified parent links.
2. m was created after t1, that is, after T's assignment to J succeeded and T was confirmed in LIST-J.
3. Two consecutive LIST-J reads, each complete under rule L step 1 and taken at a quiet moment, both start after m's `spawn-returned-*` record, and both omit m's PID.
4. m's H-ID did not signal before or between the two reads. After the second read, m's identity is re-confirmed through H-ID (§3.3 step 6).
5. Rule M gives no disagreement and no failed reading for m at either read.

What Rule O establishes, as a documentation-based inference:
- By S-5, a complete list contains every process associated with J or with any of its child jobs. So m was not associated with J or any child job of J at those reads.
- By S-2 ("the association cannot be broken"), m was also not associated with them at any time between its creation and the second read.

What Rule O does **not** establish:
- the cause (breakaway, a creation route without job inheritance such as `Win32_Process.Create`, an assignment race, or an error in the discovered parent link);
- membership after the second read;
- anything about undiscovered processes;
- that the list behaves as documented on this host (A-4 and A-40: runtime UNVERIFIED).

**Rule M (M2 agreement)**
- **Attempts.** M2 is attempted for every process whose J membership a verdict relies on, at every LIST-J read the verdict uses, by the holder through H-TGT. A missing attempt is a procedure deviation.
- **Agreement:** listed in LIST-J with M2 = YES, or omitted with M2 = NO.
- **Disagreement:** listed with M2 = NO, or omitted with M2 = YES → INCONCLUSIVE.
- **Failed, inaccessible or UNRESPONSIVE reading** → INCONCLUSIVE.
- **What M2 never does:** it never upgrades a result. Agreement adds no weight; LIST-J under Rules L and O decides the finding.
  - In practice a FAIL under Rule O is reachable only when M2 reads NO, because YES or a failed reading makes the result INCONCLUSIVE.
  - That M2 = NO is a condition for "no disagreement", not corroboration.
- **Known consequence (U20).** If `IsProcessInJob(J)` returns NO for members of J's child jobs (not documented, U2), then every member of L(T) or L(C5) gives a listed-with-NO disagreement, and PASS becomes unreachable in P2-1 and later experiments (Q-R13).

### 3.3 Identity

1. Run WMI query #1 (filtered) and record its start time Q1.
2. Open H-ID; read the creation time C (`GetProcessTimes`, 100 ns units, S-22) and the image path.
3. Run WMI query #2.
4. Accept only if all of these hold:
   - both rows are identical;
   - C ≤ Q1;
   - the image path matches;
   - C truncated to whole microseconds **exactly** equals `CreationDate`.
5. The precision of `CreationDate` is not documented (S-21). Anything else → INCONCLUSIVE, including any UNRESPONSIVE step (G16). No tolerance is assumed (U4).
6. Every later PID lookup repeats step 4 through a live handle. PIDs can be reused after termination (S-21; S-20).

### 3.4 Discovery of processes without a marker (recursive)

**The set V and activity windows**
- V starts with the verified marked processes. Verified-unmarked processes are added to it.
- Each member has an activity window [creation time, exit time]; the exit time stays "open" while it is alive.

**Ticks (from the first spawn until stage V)**
- Each tick starts **1 s after the previous tick completes** (clarified). A tick whose queries take longer, up to their G16 deadlines, widens the gap between scans. The gap is recorded, and it can only widen the limits below.
- Steps in each tick:
  1. Query WMI with `ParentProcessId ∈ {PIDs of V}`.
  2. Accept a row only if its creation time falls inside the parent's activity window. S-21 warns that `ParentProcessId` may refer to a terminated process or a reused identifier.
  3. Verify the row:
     - marked → §3.3;
     - unmarked → §3.3, plus an allowlisted image path, a verified parent, and a creation time after the run start.

     Add it to V.
  4. Repeat steps 1–3 within the tick **until no new member is added** (a fixed point).
  5. Any candidate that fails verification → INCONCLUSIVE and stop. It is never terminated individually.
  6. A query that is UNRESPONSIVE under G16 makes that scan **incomplete**. An incomplete scan never counts as a completed scan.

**Also checked:** any PID in LIST-J or in an SV list that is not in V goes through steps 2–5.

**Limits**

| Source | Shows | Does not show |
|---|---|---|
| Completed scan | No matching process existed **at that scan's instant** | Processes that started and exited between scans; their descendants once the link between them has exited unseen; processes started without a parent link to V |
| J's `TotalProcesses` | How many processes ever joined J; an excess means an unobserved joiner | Which one; anything never in J |
| SV `TotalProcesses` | The same, for that immediate job only | Everything outside it |

**Limits sentence (quoted word for word in every cleanup report):** "Completed scans and matching totals never prove that every process was discovered: processes that started and exited between scans, their descendants, and processes without a parent link to V may have been missed."

### 3.5 Cleanup stages and verdict coupling

- All stage operations run under G16.
- Cleanup runs within the G6(f) cleanup allowance.
- Cleanup is UNVERIFIED (G16(d)) if any operation in stage X, R or S, or in the final scans, is UNRESPONSIVE, or if the allowance is exceeded.

**Stage X: exit confirmation**
- **Observation first.**
  - An experiment's own observation window (P1-2: 5 s; P2-6: 5 s) runs before stage X.
  - Its observations are recorded and **frozen before any cleanup action**.
  - No cleanup action may change a frozen observation (V-5).
- **Planned step.**
  - The planned step is a termination, a crash or a kill. `TerminateProcess` is asynchronous (T2), and the timing of `TerminateJobObject` is not stated (U9).
  - The observer therefore waits through H-ID, for up to 10 s, for every member of V that is meant to end.
- **Survivor finding** (an observation):
  - A member is a survivor if it is alive at the end of that window, its identity is re-confirmed, and it appears in two consecutive complete LIST-J reads where the plan's holder of J is alive and responsive.
  - Survivor → **FAIL** where the experiment defines one; otherwise INCONCLUSIVE.
  - Any other missing signal → INCONCLUSIVE.
- **Survivor cleanup:**
  - (P2, holder alive and responsive) one further `TerminateJobObject` and a 10 s wait; then X-T for each remaining verified survivor;
  - (otherwise) X-T for each verified survivor;
  - unverified candidates are never terminated → X-INCOMPLETE.

**Procedure X-T (the only individual-termination procedure in this plan)**

Run for one verified process at a time, in reverse order of creation time (descendants before ancestors). Every call runs on a G16 worker.
1. If its H-ID has already signalled, record that self-exit as its exit and its exit code. Do not open H-TERM.
2. Re-confirm its identity through H-ID (§3.3 step 6).
3. Open H-TERM by PID with `PROCESS_TERMINATE` only. Tie it to H-ID with `CompareObjectHandles`; the result must be "same object".
4. Call `TerminateProcess(H-TERM, <fixed cleanup exit code, recorded>)`, then close H-TERM straight away. The worker records a timestamp immediately before the call (the "termination call time").
5. Wait on H-ID for up to 10 s, then record the signal time and the exit code.
6. **Failure handling.** If any of the following happens, X-T has failed for that process:
   - the H-TERM open fails, the compare fails, or the compare says "different object";
   - `TerminateProcess` fails;
   - any step is UNRESPONSIVE (G16);
   - H-ID does not signal within 10 s.

   Then:
   - stage X = X-INCOMPLETE, cleanup UNVERIFIED, and the series stops;
   - the report names the role, PID, creation time and the step that failed;
   - **no other termination route is used** (G4a);
   - any later exit (for example the 90 s self-expiry) is recorded as an observation only, and the cleanup status stays UNVERIFIED.

**Stage X results**
- **X-COMPLETE:** every member of V meant to end has signalled, through the planned step, a self-exit or X-T, and its exit code is recorded. No X-T failure.
- **X-INCOMPLETE:** anything else.

**Stage R: reference release (the action and its evidence kept separate)**
- **R0, host-held references.**
  - Host processes (the Bash tool shell, the PowerShell tool host, Claude Code) may hold handles to the processes they started directly: the observer, starters, `parent.mjs`, the mock session, P1-0's `jobinfo`.
  - These references cannot be released or evidenced. Each one is recorded by host and role as **UNKNOWN**. A missing R0 record is a procedure deviation.
  - Under G15 none of these processes is in J, so R0 never affects stage S.
- **R1, throwaway parents.**
  - **What is known:** a throwaway Node parent holds each child's process handle at least from spawn until its event loop has processed the child's exit and completed the close path (§1.2 item 11). When it releases the handle after that is not verified.
  - **The action:** every throwaway parent **outside** the measured job exits **after** stage X. It exits on `starter-may-exit`; if it has not exited after 5 s, it is ended through X-T. This applies to the starter (P2), `parent.mjs` (P1-1) and the mock session (P1-5B).
  - **The evidence:** the parent's exit, confirmed through H-ID, together with T1.
  - **R1 results:**
    - **DEMONSTRATED:** every such parent's exit is confirmed.
    - **NOT APPLICABLE:** no throwaway process outside the measured job is the parent of any member of V. In other words, every member of V whose parent is not itself covered by stage X was started directly by a host (recorded under R0). The reason is recorded. In this plan, **only P1-0** qualifies: `jobinfo`'s parent is the tool host, and `jobinfo` starts nothing.
    - **NOT DEMONSTRATED:** anything else.
  - **Residual (U16):** the documentation does not say whether those handles are already closed when the parent's process object signals. Stage S therefore reads twice and fails closed.
  - Throwaway parents **inside** J (T, C5, …) are covered by stage X and T1.
- **R2, handles we hold.** Probe processes must have exited, confirmed through H-ID. The holder closes its H-TGT handles. The observer closes any open H-TERM, then H-ID. A handle in use by an UNRESPONSIVE worker is never closed by another thread, so R2 is then NOT DEMONSTRATED. Result: DEMONSTRATED / NOT DEMONSTRATED.
- **R3, unknown holders** (for example security software): a stated residual, never evidenced. This includes any unknown handle to J.
- **Stage R results:**
  - **"KNOWN REFERENCES RELEASED; R0 UNKNOWN RECORDED"**: R1 is DEMONSTRATED, or NOT APPLICABLE with its reason recorded; R2 is DEMONSTRATED; R0 is recorded.
  - **"KNOWN REFERENCE RELEASE NOT DEMONSTRATED"**: anything else.

**Stage S: settlement**
- Possible only where **the plan's holder of J is alive and responsive** (G15 guarantees no host-held member).
- Two reads, 500 ms apart, of `ActiveProcesses`, the list and `TotalProcesses`.
- Results:
  - **SETTLED:** a count of 0, an empty and complete list, and `TotalProcesses` equal to the number of V's J members.
  - **UNSETTLED-SURVIVOR:** a listed PID verified alive as a descendant → FAIL where the experiment defines one. Cleanup: one further `TerminateJobObject`, then stages X (with X-T), R and S once more; if still not SETTLED → stop.
  - **AMBIGUOUS:** any other non-zero or incomplete result. **Never treated as FAIL, and never treated as clean.**

**Stage V: cleanup status**

| Status | Exact requirements |
|---|---|
| **VERIFIED (within §3.4 limits)** | X-COMPLETE; "KNOWN REFERENCES RELEASED; R0 UNKNOWN RECORDED"; SETTLED; a completed marker scan with nothing found; a completed recursive scan with no live member of V; no G16(d) condition; cleanup allowance not exceeded |
| **EXITS CONFIRMED (no settlement possible)** | Every requirement above except SETTLED. Available **only** in runs where stage S is impossible (V-2). |
| **UNVERIFIED** | Anything else. This includes X-INCOMPLETE, "KNOWN REFERENCE RELEASE NOT DEMONSTRATED", AMBIGUOUS, an unresolved UNSETTLED-SURVIVOR, a failed, partial, incomplete or timed-out scan, a lost observer or stalled supervisor, any G16(d) condition, an exceeded cleanup allowance, or any stage that could not be demonstrated. |

**EXITS CONFIRMED scope sentence (quoted word for word whenever this status is reported):** "EXITS CONFIRMED covers only the verified members of V, within the §3.4 discovery limits. It does not show that every process ever associated with the job has exited, that the job object has been destroyed, or that no unknown reference to the job or its members remains."

- VERIFIED has the same discovery limits. In addition, R0 and R3 stay UNKNOWN.
- UNVERIFIED stops the series (G10).
- A report must never call EXITS CONFIRMED "VERIFIED".

**Verdict–cleanup coupling (applies to every experiment)**
- **V-1. Runs where stage S is possible by design:** P2-1, P2-3, P2-4 (each mode), P2-7, P2-2, every underlying run of P2-8, and P2-6's "gap too large" path.
  - Only VERIFIED or UNVERIFIED can be reached; EXITS CONFIRMED is not available.
  - **PASS requires Stage V = VERIFIED (within §3.4 limits).**
- **V-2. Runs where stage S is impossible:**
  - P1-0, P1-1 (each variant), P1-2, P1-3 (each variant), P1-5A (each case), P1-5B (each case) and P2-0;
  - P2-6 after the holder's crash;
  - **(clarified)** P2-6 after the holder is lost or ended as unresponsive (G16(h)). Their verdict is INCONCLUSIVE in every case.

  The best status is EXITS CONFIRMED (no settlement possible), always with the scope sentence. **PASS, DETERMINED and H1a SUPPORTED require Stage V = EXITS CONFIRMED** in every variant and case the outcome covers.
- **V-3. Required status not reached:**
  - the positive result is **not** given; the verdict is **"INCONCLUSIVE — CLEANUP NOT DEMONSTRATED"**;
  - the measured observation is recorded separately as an observation, never as PASS;
  - the series stops (G10(a)).
- **V-4. Results that do not depend on cleanup:** FAIL, PREMISE NOT MET, H1a NOT SUPPORTED and labelled INCONCLUSIVE outcomes.
  - They are reported with the cleanup status next to them (for example "FAIL; cleanup UNVERIFIED").
  - An UNVERIFIED cleanup still stops the whole series (G10(f)).
- **V-5.** A cleanup action (X-T, an extra `TerminateJobObject`) never changes an observation recorded before it. Ending a survivor never turns an INCONCLUSIVE outcome into PASS.

### 3.6 M3 (optional; separate approval)

- **Undocumented interfaces.**
  - Method S (`SystemExtendedHandleInformation`) does not appear on the `NtQuerySystemInformation` page (S-14a).
  - Method P (`ProcessHandleInformation`) does not appear on the `NtQueryInformationProcess` page (S-14b).
  - `ObjectTypesInformation` is not among the two documented `NtQueryObject` classes (S-14c).
  - Both pages warn that the function "may be altered or unavailable in future versions of Windows" (S-14a, S-14b).
- Method S returns metadata for every handle on the system. It is filtered in memory to P's PID; nothing else is kept or exported.
- **Race.** A handle value may be reused before it is duplicated, and the type check does not detect reuse by another job.
  - Mitigation: P must be quiet, and the handles are enumerated again after duplication.
  - Some residual risk remains.
- H-DUP is full control of P (S-18). Duplicates follow G14. All M3 calls run under G16.
- No primary verdict depends on M3. M3 and M5 cannot make P1-2 or P2-6 FAIL reachable (§3.1).

## 4. Throwaway tools (specification only)

| Tool | Description |
|---|---|
| `leaf.mjs` | Writes its role file; waits for the ack; heartbeat every 1 s; self-expires at 90 s (event-loop timer, G16(j)). Options: children (detached or not, chosen stdio), go gate, early exit, orphan, bounded hang. Writes `spawn-returned-<child>`. |
| `starter.mjs` | Spawns T as configured. Records T's `exit` and `close` events. Exits on `starter-may-exit`. In P2-7 it may also spawn the detached control. |
| `parent.mjs` (P1-1) | Spawns in the variant's order; writes `spawn-returned-*`; exits on `starter-may-exit`. |
| `mock-session.mjs` | Spawns in the configured order. Records the watchdog `exit` event (raw time) and keeps running. Runs a 5 s guard tick that records the exit flag and the heartbeat age against 15 s. Can block its event loop for 20 s. Exits on `starter-may-exit` (P1-5B) or is killed (P1-2, P1-3, P1-5A). |
| `mock-watchdog.mjs` | Mirrors `run.mjs:523-543`; writes `RESPONSE.json`; bounded hang on a trigger. |
| `jobinfo.ps1` | Precompiled DLL; G16 supervisor and workers. M1 and M4 about itself, read twice, after `spawn-returned-*`. **Always started as its own process carrying a marker**, never run inside a tool host process. |
| `jobholder.ps1` | Precompiled DLL; G16 supervisor and workers. <br>- Creates J (unnamed, not inheritable, `KILL_ON_JOB_CLOSE` only, read back through M6). <br>- Assigns T through H-ASSIGN. <br>- Reads LIST-J, M2 (Rule M) and M5. In P2-6 it records each M5 reading's start time, completion time and value, then writes `ready-to-crash` after the final reading. <br>- Calls `TerminateJobObject` and runs stage S. <br>- Heartbeat: the supervisor's 1 s log lines (G16(a)). <br>- Never duplicates or opens jobs, never starts processes, never terminates processes individually. |
| `jobhandles.ps1` | Optional M3 only; G16. |
| Observer | Precompiled DLL; G16 supervisor, workers and monitor thread. §3.3, §3.4, G4–G6, M1, procedure X-T, stages X and R, holder supervision (G16(h)), the P2-6 crash sequence. |

## 5. Experiments

Every experiment: G9 first; the G6 timeline (measurement limit, then cleanup allowance); G16 for every DLL operation; §3.5 at the end, including V-1 to V-5; G10 and G12 apply.

### P1 — Watchdog survival and failure detection

#### P1-0 Host job census
- **Establishes:** M1 and immediate-job information for a process started by:
  - (i) a foreground Bash-tool command;
  - (ii) a background Bash-tool command;
  - (iii) a PowerShell-tool command.
- **Prerequisites:** G9 only.
- **Topology:** observer │ each tool command starts `powershell.exe -NoProfile -File jobinfo.ps1 <marker>` as a **separate child process** and waits for it.
- **Primary evidence:** M1 and M4 (flags; completeness; counts only for host lists).
- **Secondary evidence:** error codes.
- **Expected and limits:** unknown. Outer jobs are UNKNOWN to this plan.
- **Outcomes (per launch mode):**
  - **DETERMINED:** M1 measured; M4 complete or M1 = NO; **Stage V = EXITS CONFIRMED** (V-2).
  - **INCONCLUSIVE:** otherwise. This includes "CLEANUP NOT DEMONSTRATED" (V-3) and any G6 or G16 condition.
- **Cleanup:**
  - X: `jobinfo` exits, confirmed through H-ID (X-T at the planned end if needed).
  - R0: the tool hosts' handles to `jobinfo` recorded as UNKNOWN.
  - **R1: NOT APPLICABLE.** Recorded reason: `jobinfo`'s parent is the tool host (R0), and `jobinfo` starts nothing.
  - R2; scans.
  - **Best status: EXITS CONFIRMED.**

#### P1-1 libuv job model check (variants a and b)
- **Establishes:** whether this host's behaviour is consistent with §1.2 items 2–6.
- **Prerequisites:** P1-0 DETERMINED for the Bash background launch mode.
- **Topology:** observer │ Bash tool → `parent.mjs` (P).
  - **Variant a:** S (non-detached leaf), then N (non-detached `jobinfo`), then D (detached `jobinfo`).
  - **Variant b:** D2 (detached `jobinfo`) first, then S, then N.
- **Primary evidence:** SV from N.
- **Secondary evidence:** M1 for all; M4 from D and D2; optional M3.
- **Result (fixed wording), per variant, then combined:**
  - **"H1a SUPPORTED — model-consistent; the observed job is not uniquely identified as L(P)"**, only if **all** of these hold **in both variants**:
    1. both SV reads complete under rule L and identical;
    2. flags exactly `0x3C00`;
    3. the list equals {P, S, N} plus any verified-unmarked processes whose verified parent is P, S or N;
    4. D (variant a) and D2 (variant b) absent;
    5. `ActiveProcesses` equals the list count, with no member exited;
    6. `TotalProcesses` equals the number of distinct verified members;
    7. no unexplained member and no accounting discrepancy;
    8. §3.3 passed for every process, and no G13 condition;
    9. **Stage V = EXITS CONFIRMED in both variants** (V-2).
  - **"H1a NOT SUPPORTED":** determined in both variants, but any of conditions 2–7 differs. Exact values are reported; the series stops.
  - **"H1a UNDETERMINED":** any measurement INCONCLUSIVE.
  - **"INCONCLUSIVE — CLEANUP NOT DEMONSTRATED":** conditions 1–8 hold, but condition 9 does not (V-3).
- **Carry-forward:** every later conclusion that names L(X) depends on this result and repeats its caveat.
- **Cleanup:**
  - X: S, N, D or D2 exit, or are ended through X-T.
  - R1 DEMONSTRATED: P exits on `starter-may-exit` (or through X-T after 5 s), confirmed through H-ID.
  - R0: Bash's handle to P recorded as UNKNOWN.
  - R2; scans.
  - **Best status: EXITS CONFIRMED.**

#### P1-2 Non-detached watchdog, session crash
- **Establishes:** whether the watchdog ends when the session is killed, **consistent with** kill-on-close of a job consistent with L(session).
- **Prerequisites:** P1-1 "H1a SUPPORTED".
- **Topology:**
  - observer │ Bash tool → `mock-session`;
  - the session spawns the watchdog (non-detached), then J1 (non-detached `jobinfo`);
  - the observer kills the session through X-T.
- **Primary evidence:**
  - J1's SV: a complete list containing the session, the watchdog and J1, with `KILL_ON_JOB_CLOSE` set;
  - the watchdog's exit through H-ID;
  - whether `RESPONSE.json` exists.
- **Secondary evidence:** M1; optional M3, M5, M6.
- **Expected and limits:**
  - The watchdog ends within 5 s, **if the session held the last handle** (N6).
  - Host command teardown (U19) is another possible cause of death and is not excluded.
  - The plan never holds a handle to L(session). After the kill, no handle to it is known to or accessible by the plan, and an unknown handle cannot be excluded (U8).
- **Observation window:** 5 s from the session's H-ID signal, frozen before stage X cleanup.
- **Outcomes:**
  - **PASS ("watchdog ended within 5 s, consistent with kill-on-close of a job consistent with L(session); other causes not excluded")**, when all hold:
    - the premise is met;
    - the watchdog exits within 5 s;
    - no RESPONSE is written;
    - **Stage V = EXITS CONFIRMED** (V-2).
  - **FAIL:** **not reachable** (§3.1).
  - **PREMISE NOT MET:** the watchdog is absent from J1's complete list, or the kill flag is clear.
  - **INCONCLUSIVE "KILL-ON-CLOSE NOT OBSERVED":** the premise is met, but the watchdog is alive at 5 s or writes RESPONSE.
    - An unknown remaining job handle cannot be excluded, even if M5 = 2 was read earlier.
    - The watchdog is then ended through X-T (V-5: the verdict is unchanged). Stop.
  - **INCONCLUSIVE — CLEANUP NOT DEMONSTRATED:** the PASS observation holds, but Stage V is not EXITS CONFIRMED.
  - **INCONCLUSIVE:** G13 otherwise.
- **Cleanup:**
  - X: the watchdog and J1 exit; any survivor is ended through X-T.
  - R1 DEMONSTRATED: the session's exit (killed) is confirmed through H-ID.
  - R0: Bash's handle to the session recorded as UNKNOWN.
  - R2; scans.
  - **Best status: EXITS CONFIRMED**, with the §3.5 scope sentence.

#### P1-3 Detached watchdog, session crash (variants a and b)
- **Establishes, as separate findings:**
  - **F1:** the watchdog is absent from J1's job (consistent with L(session));
  - **F2:** the watchdog survives the session's crash.
- **Prerequisites:** P1-2 PASS. **E1:** after P1-2 INCONCLUSIVE "KILL-ON-CLOSE NOT OBSERVED".
- **Topology:**
  - **Variant a:** S (non-detached), then J1 (non-detached `jobinfo`), then the watchdog, detached.
  - **Variant b:** the watchdog, detached, first; then S and J1.
- **Primary evidence:**
  - J1's complete SV list;
  - the watchdog's M1 **before** the kill;
  - survival through H-ID until the planned end (60 s or less);
  - `RESPONSE.json` timing.
- **Secondary evidence:** optional M3.
- **Expected and limits:**
  - F1 is expected (§1.2 item 6; N1 in variant a).
  - By T1, terminating the session does not by itself terminate its children.
  - F2 can still be defeated by an outer job (if M1 = YES) or by host command teardown when the session's Bash command ends (U19). Neither can be observed.
- **Outcomes (per variant):**
  - **PASS:** F1 holds; the watchdog survives until the planned end and writes RESPONSE within 5 s; **Stage V = EXITS CONFIRMED** (V-2). Scope: the session's crash only.
  - **FAIL:** **not reachable** (§3.1).
  - **PREMISE NOT MET:** the watchdog is in J1's complete list.
  - **INCONCLUSIVE "DEATH NOT ATTRIBUTABLE":** F1 holds and the watchdog dies, whatever M1 shows (M1 is recorded). Stop.
  - **INCONCLUSIVE — CLEANUP NOT DEMONSTRATED:** the PASS observation holds, but Stage V is not EXITS CONFIRMED.
  - **INCONCLUSIVE:** G13 otherwise.
- **Cleanup:**
  - X: the watchdog is ended through X-T at the planned end; S and J1 exit.
  - R1 DEMONSTRATED: the session's exit (killed) is confirmed.
  - R0 recorded; R2; scans.
  - **Best status: EXITS CONFIRMED.**

#### P1-5A Watchdog's PID-based session-exit check (exit detection only; it does not detect hangs)
- **Establishes:**
  - what the PID-based check (`isAlive(process.ppid)`) reports when the session **exits**;
  - through a negative control, that it does **not** report a session that is alive but unresponsive.

  A hang is not a process exit. This mechanism is not expected to detect hangs, and no result here may be described as hang detection.
- **Prerequisites:** P1-3 PASS in variant a. **E2:** case (b) alone, in the P1-2 topology, needs P1-2 PASS plus a written decision.
- **Topology:** as P1-3 variant a, including J1.
- **Cases:**
  - (a) the session is killed through X-T;
  - **(b) NEGATIVE CONTROL:** the session stays alive but hung (a bounded busy loop). The expected result is that it is **not** detected;
  - (c) the session exits on its own straight after `spawn()` of the watchdog returns, before the watchdog's first check.
- **Primary evidence:**
  - `RESPONSE.json` (time, method);
  - the session's state through H-ID;
  - the watchdog's H-ID;
  - the watchdog's M1 before each trigger;
  - J1's SV list.
- **Expected and limits:**
  - (a), (c): RESPONSE within 2 s, or on the first or second check.
  - (b): no RESPONSE within 60 s.
  - A PID reused by a process of the same user would make the check report the session as alive. This is not induced.
  - The Node-to-libuv mapping is UNVERIFIED (U11).
- **Outcomes:**
  - **PASS:** all of:
    - (a) and (c) produce RESPONSE as expected, with the watchdog alive;
    - (b) produces no RESPONSE within 60 s, with the session and the watchdog both confirmed alive;
    - **Stage V = EXITS CONFIRMED for every case run** (V-2).
  - **FAIL:**
    - in (a) or (c), RESPONSE is missing while the watchdog is confirmed alive beyond the window; or
    - in (b), RESPONSE is written while the session is confirmed alive (a false exit report).
  - **PREMISE NOT MET:** the watchdog dies during (b) with M1 = NO. In (b) the session and its Bash command are still alive, so neither a job of the session nor command teardown explains the death. This contradicts the P1-3 premise.
  - **INCONCLUSIVE:**
    - the watchdog dies during (a) or (c), whatever M1 shows (an outer job or host teardown is possible);
    - it dies during (b) with M1 = YES or not measured;
    - the watchdog is in J1's complete list;
    - CLEANUP NOT DEMONSTRATED (V-3);
    - G13.
- **Cleanup:** per case, as P1-3. In (b), the session is ended through X-T after the window. **Best status: EXITS CONFIRMED.**

#### P1-5B The session detects watchdog failure
- **Establishes:** the timing of the session's two detection mechanisms, separately.
- **Prerequisites:** P1-2 PASS.
- **Topology:** observer │ Bash tool → `mock-session` → `mock-watchdog` (non-detached).
- **Cases:**
  - (a) the watchdog is killed through X-T;
  - (b) the watchdog hangs (a busy loop: alive, no heartbeat);
  - (c) the session's event loop is blocked for 20 s while the watchdog is killed.
- **Primary evidence:**
  - `SESSION-DETECT-exit.json`: the raw event time, and the first 5 s guard tick at which the exit flag is seen;
  - `SESSION-DETECT-heartbeat.json`: the first tick with a heartbeat age above 15 s;
  - the session keeps running for up to 40 s.
- **Secondary evidence:** heartbeat timestamps; exits through H-ID.
- **Expected:**
  - (a) the event within 1 s, seen at the next tick; heartbeat detection within 20 s;
  - (b) no exit event; heartbeat detection within 20 s;
  - (c) both detected only after the block ends.
- **Outcomes:**
  - **PASS:** all three cases as expected, and **Stage V = EXITS CONFIRMED for each case** (V-2).
  - **FAIL:** a missed or false detection while the session is confirmed alive.
  - **PREMISE NOT MET:** not used.
  - **INCONCLUSIVE:** the session ended before the heartbeat detection; CLEANUP NOT DEMONSTRATED; G13.
- **Cleanup:**
  - X: the watchdog, if alive after (b), is ended through X-T.
  - R1 DEMONSTRATED: the session exits on `starter-may-exit` (or through X-T after 5 s), confirmed.
  - R0 recorded; R2; scans.
  - **Best status: EXITS CONFIRMED.**

### P2 — Job Object containment

**Standard set D** (started by T after go, each with `spawn-returned-*`):

| ID | Process |
|---|---|
| C1 | non-detached, `stdio: 'ignore'` |
| C2 | detached |
| C3 | non-detached, inherited stdio (a console host may appear, §3.4) |
| C4 | non-detached, closes its pipes |
| C5 | starts G1 (non-detached) |
| C6 | starts G2 (detached), then exits |

**Time points**
- **t0:** T before its assignment to J.
- **t1:** T after its assignment to J succeeded and T was confirmed in LIST-J.
- **t2:** every member of D acknowledged and quiet, before any exit except C6's planned one.

**E_J(t) (defined from discovery, not from LIST-J):** T plus every verified, live descendant of T in V at t (§3.4), excluding any control process that the experiment deliberately places outside J. Per N4, every member of E_J(t) is expected to be in J.

**Holder supervision (all P2 experiments with J):** G16(h) applies throughout. An unresponsive holder → INCONCLUSIVE; cleanup by X-T; Stage V cannot be VERIFIED.

#### P2-0 Hierarchy map without J
- **Establishes:** the job layout of the starter, T and D without J.
- **Prerequisites:** P1-1 "H1a SUPPORTED".
- **Primary evidence:** SV lists from `jobinfo` siblings under T and under C5.
- **Secondary evidence:** M1.
- **Outcomes:**
  - **DETERMINED:** all entries measured, lists complete, **Stage V = EXITS CONFIRMED** (V-2).
  - **INCONCLUSIVE:** otherwise, including CLEANUP NOT DEMONSTRATED.
- **Cleanup:**
  - X (with X-T where needed);
  - R1 DEMONSTRATED (the starter exits after X, confirmed);
  - R0; R2; scans;
  - no J, so no stage S.
  - **Best status: EXITS CONFIRMED.**

#### P2-1 T started detached, then assigned to J
- **Establishes:** **observed** containment of the descendants of T **that §3.4 discovers**, and their termination by `TerminateJobObject`.
- **Prerequisites:** P2-0 DETERMINED.
- **Topology:**
  - observer │ holder (J) │ Bash tool → `starter.mjs` → T (detached) → D;
  - the starter makes no non-detached spawn, so it has no libuv job of its own;
  - G15 holds: T's parent is the starter.
- **Starter's handle to T:** held from spawn at least until the starter's event loop has processed T's exit (§1.2 item 11).
  - Stage R1 action: the starter exits after stage X.
  - Evidence: its exit through H-ID, plus T1.
- **Primary evidence, and what each supports:**
  - **LIST-J (rule L) at t1 and t2:** documented to include child-job members (J3). It supports "each discovered descendant was in J or a child job of J at that moment". It shows nothing about undiscovered processes.
  - **Rule O:** the only basis for an omission finding.
  - **`TotalProcesses`:** supports "no process joined J unobserved". It says nothing about processes that never joined J (§3.4; U21).
  - **Aggregated nested accounting (J4):** supports counting members of L(T) and L(C5) in J's figures.
  - **M2:** secondary, under Rule M.
  - **Stage S:** supports "no reference to any J member remained" that the plan's readings can show.
- **Expected:** per N4 (model-consistent), every discovered descendant is in J. A-31 may cause a silent non-assignment (the process stays in J) or a C5 abort (INCONCLUSIVE).
- **Outcomes:**
  - **PASS ("observed containment of discovered descendants under the measured conditions; not proof that no undiscovered descendant existed outside J")**, when all hold:
    - the assignment succeeded;
    - at t1 and at t2, two consecutive complete LIST-J reads each contain every member of E_J;
    - Rule M gives no disagreement and no failed reading;
    - `TotalProcesses` matches;
    - **Stage V = VERIFIED (within §3.4 limits)** (V-1).
  - **FAIL:**
    - a Rule O omission finding for any member of E_J; or
    - a stage X survivor; or
    - stage S UNSETTLED-SURVIVOR.

    The FAIL is reported with its cleanup status (V-4). It stops P2-1's branch (G10(b)). P2-3 is then possible only through E6.
  - **PREMISE NOT MET:** the assignment of T was refused for a documented reason (for example UI limits, S-7).
  - **INCONCLUSIVE:**
    - any Rule M disagreement or failed reading;
    - AMBIGUOUS settlement;
    - "KNOWN REFERENCE RELEASE NOT DEMONSTRATED";
    - CLEANUP NOT DEMONSTRATED (V-3);
    - G13, including G6 and G16 conditions.
- **Cleanup:** X → R (R1 starter, R0, R2) → S → V. **Only VERIFIED or UNVERIFIED can be reached.**

#### P2-3 T started non-detached, then assigned to J: comparison branch
- **Establishes:** whether observed containment differs when T is already in a job consistent with L(starter).
- **Prerequisites:** P2-0 DETERMINED **and** P2-1 PASS.
  - **E3:** after P2-1 INCONCLUSIVE or PREMISE NOT MET.
  - **E6:** after P2-1 FAIL, under E6's conditions.
  - Neither exception is a normal prerequisite; each needs its own written decision.
- **Topology:** the starter spawns T non-detached, so the starter gets a job consistent with L(starter) and assigns itself to it. J nests beneath that job.
- **Starter rules:**
  - **Phase 1 (until stage X completes):** the starter must stay alive.
    - Its liveness is checked through H-ID at every reading.
    - Reason: if its exit closed the last handle to its job, kill-on-close would end J's whole subtree (T3; conditional on N6).
  - **Phase 2 (stage R1):** the starter exits on `starter-may-exit`, or through X-T after 5 s, and its exit is confirmed.
    - Any kill-on-close effect at that point affects only processes already confirmed exited.
    - The report checks this against stage X.
- **Primary evidence:**
  - SV at t0 (the starter's job lists the starter and T);
  - LIST-J at t1 and t2 (Rules L, O);
  - `TotalProcesses`;
  - the starter's liveness log;
  - stage S.
- **Secondary evidence:** M1; M2 (Rule M); optional M3.
- **Hypothesis H9 (neutral):** the same observed containment as P2-1.
- **Outcomes:**
  - **PASS:** the P2-1 PASS conditions (same narrowed wording), **and** the starter alive throughout phase 1, **and Stage V = VERIFIED** (V-1).
  - **FAIL:** as P2-1, with the starter confirmed alive at both reads of the finding. It stops P2-3's branch; P2-8 is then possible only through E4.
  - **PREMISE NOT MET:** T absent from the starter's job at t0, or the assignment to J refused.
  - **INCONCLUSIVE:** the starter died during phase 1; Rule M disagreement or failure; AMBIGUOUS settlement; CLEANUP NOT DEMONSTRATED; G13.
- **Reporting under E3 or E6:** the report states which exception applied, and repeats P2-1's result unchanged.
- **Cleanup:** X → R (R1 is phase 2) → S → V. **Only VERIFIED or UNVERIFIED can be reached.**

#### P2-4 Runner shape
- **Establishes:** observed containment (narrowed as in P2-1) for the `node --test` runner, in process-isolation mode and in `--test-isolation=none` mode. The two modes test different things.
- **Prerequisites:** **either**
  - P2-1 PASS (P2-1's start mode may be used; P2-3's start mode only if P2-3 also PASSED); **or**
  - P2-3 PASS reached under E3 or E6, with that decision naming P2-4. Only P2-3's start mode may then be used.
- **Primary evidence:** as P2-1. Runner subprocesses are found through §3.4 (the test-file path carries the marker).
- **Outcomes, per mode:**
  - **PASS / FAIL / INCONCLUSIVE:** as P2-1, using Rules O and M. Each mode's PASS requires **that mode's run to reach Stage V = VERIFIED** (V-1).
  - **PREMISE NOT MET:** the runner did not start its subprocess in process-isolation mode.
- **Overall:** P2-4 PASS requires PASS in both modes.
- **Cleanup:** as for the start mode used. **Only VERIFIED or UNVERIFIED can be reached.**

#### P2-5 Standard streams and held pipes: SUSPENDED
- **Why the original topology cannot test pipe behaviour:**
  - G1 is a non-detached descendant of T. If its assignment succeeded, it is in a job beneath a job consistent with L(T).
  - **If** T holds the last handle to that job (N6), T's exit terminates G1 through kill-on-close of child jobs (T3).
  - If G1's assignment failed (A-31), or another holder exists, G1 may survive.
  - Either way, G1's survival depends on job and handle conditions, not on pipes.
- **Status:** withdrawn from the sequence. If run, it would be INCONCLUSIVE by construction.
- **Proposed P2-5′ (only through E5, after review; not reviewed):**
  - T makes **no** non-detached spawn, so it has no libuv job (§1.2 item 2).
  - T starts H **detached**, with stdout and stderr inherited, then exits.
  - **Open points:** whether libuv allows detached plus inherited stdio (not checked in source); console allocation (no `CREATE_NO_WINDOW`); whether this tests what the reviewers need.

#### P2-6 Kill-on-close when the holder crashes
- **Establishes:** whether **kill-on-close is observed** when the holder (the only **known** holder of J's handle) is killed. This is evidence, never proof.
- **Prerequisites:** P2-1 PASS.
- **Ownership rules:**
  - J is unnamed (it cannot be opened, T5) and not inheritable;
  - the plan never duplicates it;
  - no M3 against the holder;
  - the observer verifies the holder.

  These rules exclude handles created **by the plan**. They do not exclude a handle obtained by an unknown third party through duplication (N5/N6, U8, R3).
- **Primary evidence:** the three M5 readings defined below; member exits through H-ID.
- **Secondary evidence:** the holder's heartbeat.
- **M5 readings and the 200 ms rule (revised):**
  - **Readings.** Three M5 readings, each run on a holder G16 worker. Each one records its start time, completion time and value:
    - **M5-a** at t1;
    - **M5-b** at t2;
    - **M5-c**, the **final** reading, taken on the observer's request immediately before the crash.
  - **Value rule.** All three must read exactly 1.
  - **Where the 200 ms applies.** The 200 ms limit applies **only** between the **start of M5-c** and the **crash instant**. No 200 ms limit applies between M5-a, M5-b and M5-c, or between M5-a or M5-b and the crash.
    - The start of M5-c is used, not its completion. The reading reflects some instant inside the read, so measuring from its start is the stricter choice.
  - **Crash instant.** The crash is X-T on the holder, performed by the observer. The crash instant is the **termination call time** that the observer's worker records immediately before `TerminateProcess` (X-T step 4).
  - **Crash sequence.**
    1. The observer completes X-T steps 1–3 on the holder (identity re-confirmed, H-TERM opened and tied to H-ID).
    2. The observer requests M5-c.
    3. The holder takes M5-c, records its start time, completion time and value, then writes `ready-to-crash`.
    4. The observer reads `ready-to-crash`. Immediately before the call, its X-T worker compares the clock with M5-c's start time:
       - more than 200 ms elapsed, or M5-c ≠ 1 → **no crash**. H-TERM is closed, and the "gap too large" path follows;
       - otherwise, it records the termination call time and calls `TerminateProcess` (X-T step 4).
  - **Post-crash check.**
    - The recorded interval, from M5-c start to the termination call time, must be **200 ms or less**.
    - If the recorded interval exceeds 200 ms (for example through scheduling delay after the check), the verdict is **INCONCLUSIVE "FINAL-READ GAP NOT MET"**. The crash has already happened, so post-crash cleanup follows.
  - **Recorded, but not part of the rule:**
    - the M5-c completion → crash interval;
    - the M5-c start → holder H-ID signal interval.

    `TerminateProcess` is asynchronous (T2), and when the holder's handles close relative to the signal is not stated (U16). So the actual closing of the holder's J handle lies somewhere between the crash instant and the signal, and the plan cannot bound when.
  - **Clock caveat.** M5-c's times are recorded by the holder, and the crash instant by the observer. Their comparability is UNVERIFIED (A-13, U12). The PASS wording therefore stays "under the measured conditions".
- **Limits (unchanged in substance).**
  - A reading of 1 shows one handle to J at that reading's instant.
  - It cannot exclude a handle opened or duplicated afterwards: in the ≤ 200 ms interval, or during the asynchronous termination.
  - The stability of the M5 interface is not documented (S-14c).
- **Expected:** members exit within 2 s.
- **What a real FAIL would need, and why it cannot be reached:**
  - It would need proof that no other handle to J existed at the instant the holder's handle closed.
  - That needs an atomic count at the moment of closing, or a way to inspect J afterwards.
  - Neither exists through the documented interfaces this plan uses (§3.1).
- **Handles after the crash:**
  - The holder's handle, the only handle **known** to the plan, is closed by the holder's termination (T1).
  - J is unnamed, so the plan cannot open it again (T5).
  - So **no known or accessible handle to J remains**. Whether an **unknown** handle remains cannot be determined.
  - If one does, then:
    - J continues to exist (T1);
    - kill-on-close has not fired (T3), so members may still be running;
    - members the plan did not discover cannot be found or ended;
    - nothing about J can be read after the crash.
- **Step 1, the observation (recorded and frozen first):**
  - The window runs for 5 s from the holder's H-ID signal.
  - For each member of E_J(t2), the observer records either its exit time (H-ID) or "alive at 5 s".
  - This observation is final. It is recorded before any cleanup action, and V-5 applies.
- **Step 2, survivor cleanup (inside stage X, before the starter's R1 exit):**
  - For every member of V still alive at 5 s, procedure X-T runs, descendants before ancestors.
  - `TerminateJobObject` is not available, because no known or accessible handle to J remains.
  - Processes that exit during cleanup without an X-T call (for example through the kill-on-close of L(T) when T ends) are recorded as cleanup-phase self-exits (X-T step 1). They are **not** part of the observation.
- **Step 3, if cleanup fails:**
  - Any X-T failure gives X-INCOMPLETE and cleanup UNVERIFIED, and the series stops.
  - The report names the role, PID, creation time and failed step.
  - No other termination route is used (G4a).
  - A later exit, including self-expiry, is recorded as an observation only; the status stays UNVERIFIED (U22).
- **Outcomes:**
  - **PASS ("kill-on-close observed under the measured conditions")**, when all hold:
    - M5-a, M5-b and M5-c all read 1;
    - **the recorded interval from M5-c's start to the crash instant is 200 ms or less**;
    - every member of E_J(t2) exited within 5 s of the holder's H-ID signal;
    - **Stage V = EXITS CONFIRMED (no settlement possible)** (V-2), reported with the §3.5 scope sentence.
  - **FAIL:** **not reachable.**
  - **PREMISE NOT MET:** not used.
  - **INCONCLUSIVE "KILL-ON-CLOSE NOT OBSERVED":** all readings 1, the final-read rule met, and any member alive at 5 s.
    - A late or unknown third-party handle cannot be excluded. The safety relevance is stated in the report.
    - The verdict stays INCONCLUSIVE whatever the cleanup result (V-5), and the cleanup status is reported next to it.
    - Stop.
  - **INCONCLUSIVE "FINAL-READ GAP NOT MET":** the crash happened, but the recorded M5-c-start-to-crash interval exceeds 200 ms. Post-crash cleanup; V-2.
  - **INCONCLUSIVE — CLEANUP NOT DEMONSTRATED:** the PASS observation holds, but Stage V is not EXITS CONFIRMED.
  - **INCONCLUSIVE, other cases:**
    - any M5 reading other than 1, or unreadable or UNRESPONSIVE (if this is M5-c, no crash: gap-too-large handling);
    - the holder lost before `ready-to-crash`: member exits recorded as observation only; remaining members ended through X-T; V-2;
    - the holder unresponsive (G16(h)): members ended through X-T first, then the holder; any kill-on-close effect not counted; V-2;
    - **gap too large** (the pre-crash check fails): no crash. The holder cleans up normally through `TerminateJobObject`; normal stages apply, and only VERIFIED or UNVERIFIED can be reached (V-1);
    - G13.
- **Post-crash cleanup evidence (kept separate):**
  - X with X-T, through H-ID;
  - R1 DEMONSTRATED (the starter exits after X), R0, R2;
  - **no stage S**, because no known or accessible handle to J remains;
  - unobserved joiners to J, and any members not discovered, cannot be detected after the crash.
  - **Best status: EXITS CONFIRMED (no settlement possible)**, always with the §3.5 scope sentence. It covers only the verified members of V within the §3.4 limits. It does **not** show that J was destroyed, that every process ever in J has exited, or that no unknown handle to J remains. The post-crash path can never be VERIFIED.

#### P2-7 What counts and lists can and cannot show
- **Establishes:**
  - **H13a:** before any exit, at quiet moments, J's complete list equals E_J(t), and `ActiveProcesses` equals |E_J(t)|.
  - **H13b:** a control process outside J (a detached child of the starter, which is not in J) is never listed.
  - A zero reading for J says nothing about processes outside J.
- **Prerequisites:** P2-1 PASS.
- **Primary evidence:** LIST-J and accounting before exits (Rules L, O); `TotalProcesses`; the control's absence from every J list; stage S.
- **Secondary evidence:** M2 for all, including the control (Rule M).
- **Outcomes:**
  - **PASS:** H13a and H13b hold at every quiet reading; no Rule M disagreement or failure; `TotalProcesses` matches; **Stage V = VERIFIED** (V-1).
  - **FAIL:**
    - a Rule O omission finding for a member of E_J; or
    - the control is listed in two consecutive complete LIST-J reads, with its identity re-confirmed through H-ID and no Rule M disagreement or failure.
  - **PREMISE NOT MET:** the control is in J at its start.
  - **INCONCLUSIVE:**
    - the list or `ActiveProcesses` is higher than E_J (an unobserved joiner, U3, or a discovery error);
    - `ActiveProcesses` differs from the list count while the list equals E_J;
    - any count comparison after an exit;
    - a Rule M disagreement or failure;
    - AMBIGUOUS settlement;
    - CLEANUP NOT DEMONSTRATED;
    - G13.
- **Cleanup:** as P2-1. The control is ended through X-T in stage X, before the starter's R1 exit. **Only VERIFIED or UNVERIFIED can be reached.**

#### P2-8 Launch modes
- **Establishes:** whether P2-1 and P2-3 results are the same for foreground and background Bash-tool launches.
- **Prerequisites:** P1-0 DETERMINED for both modes; P2-1 PASS; P2-3 PASS. **E4** for P2-3 FAIL. Not available after P2-1 FAIL (E6 does not cover P2-8).
- **Primary evidence:** P2-1 and P2-3 evidence per mode; M1 of every relevant process per mode; the time each host command ended.
- **Outcomes:**
  - **PASS:** identical measured results, **and every underlying run reached Stage V = VERIFIED** (V-1).
  - **DIFFERENCE OBSERVED, not attributable → INCONCLUSIVE:** results differ, and either:
    - any relevant process had M1 = YES in either mode; or
    - the difference arose after a host command had ended.
  - **FAIL:** all of:
    - results differ;
    - **every** relevant process had M1 = NO in both modes, apart from J and SV-read libuv jobs;
    - the difference was observed before any host command ended.

    Other environmental causes are still listed. Reported with cleanup status (V-4).
  - **INCONCLUSIVE — CLEANUP NOT DEMONSTRATED:** any underlying run without VERIFIED, when the results are otherwise identical.
  - **PREMISE NOT MET:** not used.
- **Cleanup:** as P2-1 and P2-3, per run.

#### P2-2 Explicit breakaway inside J (last in the binding order)
- **Establishes:** whether a member of J whose **immediate job is consistent with J** can place a child outside J using `CREATE_BREAKAWAY_FROM_JOB`.
- **Why the launcher must be detached:**
  - A non-detached child of T would have an immediate job consistent with L(T), which has `SILENT_BREAKAWAY_OK`.
  - Its children would break away from that job **with or without** the flag (B3), so control and test calls could not be told apart.
- **Prerequisites:** P2-1 PASS.
- **Topology:** as P2-1, but T starts the launcher **detached**.
  - The launcher is `powershell.exe` loading the precompiled DLL (G16 applies).
  - Per §1.2 item 6 and B3 (model-consistent), it is not in L(T) and stops at J, so its immediate job is J-consistent.
  - Steps:
    1. The launcher records M4.
    2. **Control call:** `CreateProcess(leaf.mjs)` without the flag.
    3. **Test call:** `CreateProcess(leaf.mjs, CREATE_BREAKAWAY_FROM_JOB)`.
- **Premise (positive evidence required before the test call):**
  - the launcher's M4 flags equal J's M6 flags (`KILL_ON_JOB_CLOSE` only, so no breakaway flags);
  - its complete M4 list equals LIST-J read at the same quiet moment;
  - the launcher is in LIST-J.

  This is model-consistent identification as J, not unique identification.
- **Documentation basis:**
  - B1: "the job must set the JOB_OBJECT_LIMIT_BREAKAWAY_OK limit". J does not.
  - B3 and B4 (stated for silent or implicit breakaway): no breakaway if the immediate job does not allow it.
  - The documentation does **not** state whether the call fails or the child stays in J, and gives no error code.
  - Whether B3 and B4 govern the explicit flag is UNVERIFIED.
- **Primary evidence:** the premise readings; both call results and error codes; LIST-J for each child (Rules L, O).
- **Secondary evidence:** M1, and M2 under Rule M, for both children.
- **Outcomes:**
  - **PASS:** all of:
    - the premise is met;
    - the control child is in two consecutive complete LIST-J reads;
    - the test call succeeded, and the test child is in two consecutive complete LIST-J reads;
    - no Rule M disagreement or failure;
    - **Stage V = VERIFIED** (V-1).
  - **FAIL:** the premise is met, the test child was created, and there is a Rule O omission finding for it. Reported with cleanup status (V-4).
  - **PREMISE NOT MET:** the premise readings are not J-consistent, or the launcher is not in LIST-J.
  - **INCONCLUSIVE:**
    - the control call failed;
    - **the test call failed, with any error code** (its cause cannot be positively established from documentation);
    - **"CONTROL CHILD OUTSIDE J":** a Rule O omission finding for the control child; its safety relevance is stated (Q-R16);
    - a Rule M disagreement or failure;
    - CLEANUP NOT DEMONSTRATED;
    - G13.
- **Cleanup:** as P2-1. **Only VERIFIED or UNVERIFIED can be reached.**

## 6. Dependencies and binding order

| Experiment | Required prerequisite result(s) | Exception |
|---|---|---|
| P1-0 | — | — |
| P1-1 | P1-0 DETERMINED (Bash background) | — |
| P1-2 | P1-1 "H1a SUPPORTED" | — |
| P1-5B | P1-2 PASS | — |
| P1-3 | P1-2 PASS | E1 |
| P1-5A | P1-3 PASS (variant a) | E2 (case b only; needs P1-2 PASS) |
| P2-0 | P1-1 "H1a SUPPORTED" | — |
| P2-1 | P2-0 DETERMINED | — |
| P2-3 | P2-0 DETERMINED **and** P2-1 PASS | **E3** (P2-1 INCONCLUSIVE or PREMISE NOT MET); **E6** (P2-1 FAIL) |
| P2-4 | P2-1 PASS; **or** P2-3 PASS under E3 or E6 with P2-4 named (P2-3's start mode only) | through E3 or E6 only, as stated |
| P2-6 | P2-1 PASS | — |
| P2-7 | P2-1 PASS | — |
| P2-8 | P1-0 DETERMINED (both modes), P2-1 PASS, P2-3 PASS | E4 (P2-3 FAIL) |
| P2-2 | P2-1 PASS | — |
| P2-5 | SUSPENDED | E5 |

Every PASS, DETERMINED and H1a SUPPORTED above already includes its V-1 or V-2 cleanup requirement.

**Binding order (G12):** P1-0 → P1-1 → P1-2 → P1-5B → P1-3 → P1-5A → P2-0 → P2-1 → P2-3 → P2-4 → P2-6 → P2-7 → P2-8 → P2-2.
- An experiment whose prerequisites are not met is skipped and recorded as "not run (prerequisite)".
- The order continues **only if** no G10(a) or G10(f) stop has occurred, or a written decision under G10(d) names the next experiment.
- **After a P2-1 FAIL:** G10(b) applies. P2-3 runs only under E6, and P2-4 only if the E6 decision names it and P2-3 PASSED. P2-6, P2-7, P2-8 and P2-2 are recorded as "not run (branch stopped by P2-1 FAIL)".
- P2-2 is last because a refused call is INCONCLUSIVE and would stop the series.

```
P1-0 ─DET─► P1-1 ─H1a SUPPORTED─┬─► P1-2 ─PASS─┬─► P1-5B
                                │               └─► P1-3 ─PASS(a)─► P1-5A
                                │                     ▲ E1            ▲ E2 (case b)
                                └─► P2-0 ─DET─► P2-1 ─PASS─┬─► P2-3 ─PASS─┐
                                                 │         ├─► P2-4 ◄─────┘
                                                 │         ├─► P2-6
                                                 │         ├─► P2-7
                                                 │         └─► P2-2 (last)
                                                 ├─INCONCLUSIVE / PREMISE NOT MET─E3─► P2-3 ─PASS─► P2-4*
                                                 └─FAIL (cleanup VERIFIED)────────E6─► P2-3 ─PASS─► P2-4*
               * P2-3's start mode only, and only if the written decision names P2-4
               P2-8 ◄── P1-0 DET (both modes) + P2-1 PASS + P2-3 PASS   (E4: P2-3 FAIL)
               P2-5 SUSPENDED (E5 → P2-5′ after documentation review)
Any INCONCLUSIVE (incl. CLEANUP NOT DEMONSTRATED) / PREMISE NOT MET / NOT SUPPORTED /
UNDETERMINED / cleanup UNVERIFIED (also after a FAIL) → whole series stops (G10a, G10f)
A FAIL stops its branch (G10b); only E4 and E6 name a FAIL
```

## 7. Evidence checklist (per experiment)

- [ ] Approval reference; any written reviewer decision (E1–E6, or after a G10 stop), with the experiments it names.
- [ ] Environment: Windows build; `node.exe` path and SHA-256; libuv 1.52.1; PowerShell version; launch mode; free RAM.
- [ ] G9 raw output (no Docker); script and DLL SHA-256 values.
- [ ] §3.3 identity records; spawn order; `spawn-returned-*` times; t0, t1 and t2 timestamps.
- [ ] Each handle: class, rights, open result, `CompareObjectHandles` result, close time.
- [ ] **G6 timeline (revised):**
  - T0;
  - planned step against the earliest start; any early self-expiry;
  - the end of measurement, and whether the measurement limit was reached and when it was acted on;
  - the start of cleanup;
  - whether the cleanup allowance was exceeded, and when the interim record was written;
  - the final-record time against T0 + 270 s.
- [ ] **G16 log:**
  - every worker operation (name, target, start, deadline, end or UNRESPONSIVE, any late result);
  - supervisor heartbeat lines and the largest gap between them;
  - the monitor thread's records;
  - holder heartbeat ages.
- [ ] Primary evidence:
  - SV and LIST-J, with completeness fields, mapping and `TotalProcesses`;
  - each Rule O finding with all five conditions shown;
  - the Rule M table (per process, per read: LIST-J listed or omitted; M2 YES, NO, FAILED or UNRESPONSIVE; agreement status).
- [ ] P2-7: E_J(t) at each reading and how it was derived.
- [ ] Recursive-scan log (fixed-point iterations, activity windows, tick start and end times, incomplete scans).
- [ ] Frozen observations (P1-2, P2-6, stage X survivor findings), recorded before any cleanup action.
- [ ] Each X-T run: role, PID, creation time, whether H-ID had already signalled, H-TERM open and compare results, termination call time, `TerminateProcess` result, signal time, exit code, and the failed step if any.
- [ ] Stages recorded separately:
  - X: X-COMPLETE / X-INCOMPLETE;
  - R: each R0 entry by host and role; R1 as DEMONSTRATED / NOT APPLICABLE (with reason) / NOT DEMONSTRATED; R2; and the stage R result name;
  - S;
  - V.
- [ ] The §3.4 limits sentence word for word, and the EXITS CONFIRMED scope sentence word for word where that status is reported.
- [ ] The coupling rule applied (V-1 or V-2) and its effect on the verdict (V-3, V-4).
- [ ] P1-2, P1-3, P1-5A: M1 before the kill; F1 and F2 recorded separately; any "KILL-ON-CLOSE NOT OBSERVED" or "DEATH NOT ATTRIBUTABLE" label.
- [ ] P1-5B: raw event times and guard ticks.
- [ ] P2-2: premise readings; control and test results and codes.
- [ ] P2-3: which prerequisite path applied (normal, E3 or E6), and P2-1's result repeated unchanged.
- [ ] **P2-6 (revised):**
  - M5-a, M5-b and M5-c, each with start time, completion time, value and worker status, and which process recorded each time;
  - the `ready-to-crash` time;
  - the observer's pre-crash clock reading and the check result;
  - the termination call time (crash instant);
  - **the M5-c-start → crash interval (the rule) and whether it is 200 ms or less**;
  - the M5-c-completion → crash interval and the M5-c-start → holder-signal interval (recorded only);
  - the clock caveat (A-13, U12);
  - the 5 s observation table;
  - the statement that an unknown handle to J cannot be excluded.
- [ ] P2-8: M1 per process per mode; host command end times; the Stage V status of every underlying run.
- [ ] Verdict, with the exact rule applied; the attribution caveat wherever L(X) or J-consistency is named.
- [ ] Deviations.

## 8. Risk register

| # | Risk | Safeguard |
|---|---|---|
| R1 | Unrelated process terminated | §3.3 identity; X-T ties H-TERM to H-ID; J contains only T's tree; G15 |
| R2 | Processes left running | Self-expiry (backstop only); X-T; §3.5; G11. A failed X-T → UNVERIFIED and stop. |
| R3 | Antivirus reacts to the DLL or scripts | No setting changes; INCONCLUSIVE |
| R4 | Unrelated process data captured | G8 |
| R5 | Results specific to this PC and versions | Versions recorded |
| R6 | Overlap with real sessions or Supabase | G9 |
| R7 | Memory pressure | At least 2 GB free; borderline → INCONCLUSIVE |
| R8 | Observer lost | G6(h), G16(f), G16(g) → UNVERIFIED |
| R9 | Code drifts into the project | Scratchpad only |
| R10 | Results misread as P3, G3 or G4 evidence | Section 0 repeated in every report |
| R11 | System-wide handle metadata (optional M3) | §3.6; separate approval |
| R12 | Duplicates keep a job alive | G14 |
| R13 | A blocking call (WMI, job, NT, handle operations) hangs | G16 worker with a 10 s deadline → UNRESPONSIVE → INCONCLUSIVE; cleanup UNVERIFIED where G16(d) applies. The bound itself is UNVERIFIED (A-43, A-44). |
| R14 | Late or unknown third-party handle in P1-2 or P2-6 | FAIL unreachable; "KILL-ON-CLOSE NOT OBSERVED"; never described as "no handle remains" |
| R15 | CPU load from hang cases | Bounded |
| R16 | H-DUP is full control of P | Optional M3 only; throwaway P only |
| R17 | `DUPLICATE_CLOSE_SOURCE` | Forbidden |
| R18 | Non-atomic reads | Rule L steps 2–3; Rule O requires two reads |
| R19 | Fatal libuv abort in a member (A-31) | INCONCLUSIVE |
| R20 | Unmarked processes | §3.4 |
| R21 | Observer in an unknown outer job | G6 |
| R22 | Visible console window (C3) | Recorded |
| R23 | Settlement never reaches 0 | AMBIGUOUS → UNVERIFIED → stop; PASS unreachable (V-1) |
| R24 | Starter's early exit in P2-3 | Phase 1 rule → INCONCLUSIVE |
| R25 | Host command teardown ends detached processes (U19) | Deaths in P1-3 and P1-5A (a)/(c) → INCONCLUSIVE |
| R26 | Short-lived unmarked processes escape discovery | §3.4 limits sentence in every report |
| R27 | Host-held handles to directly launched processes | R0 recorded as UNKNOWN; G15 keeps them out of J |
| R28 | Handles still open when a parent's exit signals (U16) | Two settlement reads; fail closed; the stage R name claims only *known* references |
| R29 | M2 nested semantics make every PASS INCONCLUSIVE (U20) | Recorded; Q-R13; M2 never promoted |
| R30 | `TotalProcesses` counts nested re-association differently (U21) | Rule L step 4 fails closed; recorded |
| R31 | A survivor cannot be ended through X-T (U22) | UNVERIFIED, stop, report; no other route |
| R32 | Cleanup actions mistaken for observations | Observations frozen first; V-5 |
| R33 | An unknown handle keeps J alive after the holder's crash; undiscovered members keep running (P2-6) | Cannot be detected. EXITS CONFIRMED scope sentence; marked processes self-expire at 90 s (backstop only); residual stated in every P2-6 report. |
| R34 (updated) | The observer's supervisor thread, or the whole observer process, stops making progress, so the measurement limit and the cleanup allowance are not acted on | Monitor thread (G16(f)); operator rule at T0 + 270 s (G16(g)) → UNVERIFIED, stop; no in-plan termination route (U23, U24); never described as a hard deadline (G6(g)) |
| R35 | An abandoned worker blocks its process's exit or termination | Never closed or reused by other threads; residual U25; any resulting X-T failure → UNVERIFIED |
| R36 | Running P2-3 after a P2-1 containment failure | Only under E6, with P2-1 cleanup VERIFIED and a written decision; P2-1 FAIL reported unchanged |
| **R37** | The P2-6 200 ms rule relies on timestamps from two processes (A-13) | Rule measured from M5-c's **start**; pre-crash check plus post-crash check; clock caveat in every report; PASS stays "observed under the measured conditions" |
| **R38** | The cleanup allowance is too short for a worst-case cleanup, giving systematic UNVERIFIED results (U26) | Fails closed; remaining cleanup steps still carried out; the value is a reviewer decision (Q-R11, Q-R22) |
| **R39** | The supervisor's sliced waits slow the 1 s heartbeat, or a log write blocks | A heartbeat gap is recorded; the monitor's 20 s stall rule; a blocked write falls under U23 |

## 9. Assumption register (complete)

| ID | Assumption | Status | Source (Appendix S) |
|---|---|---|---|
| A-1 (Rev 3) | Parent not in its libuv job | **INCORRECT** | S-30 |
| A-1a | Lazy creation at the first non-detached spawn | VERIFIED | S-30 |
| A-1b | Parent self-assignment; access denied ignored; other errors fatal | VERIFIED | S-30 |
| A-1c | Non-detached children assigned after creation; access denied ignored; other errors fatal | VERIFIED | S-30 |
| A-1d | Detached children never assigned; created suspended | VERIFIED | S-30 |
| A-1e | No `CREATE_BREAKAWAY_FROM_JOB` | VERIFIED (`process.c` only) | S-30 |
| A-1f | Flags `0x3C00`; unnamed; not inheritable | VERIFIED (source; flag values S-3) | S-30, S-3 |
| A-1g | No other holder of the libuv job's handle | `process.c` VERIFIED; elsewhere **UNVERIFIED** | S-30 |
| A-1h | Assignments succeed on this host | UNVERIFIED (host-specific) | P1-1 |
| A-2 | Without an outer-job handle, the plan sees only any-job membership and immediate-job information | VERIFIED as narrowed | S-8, S-9, S-2 |
| A-2b | Outer jobs exist here | UNVERIFIED (host-specific) | P1-0 |
| A-3a | Nesting rules and ordering | VERIFIED | S-1, S-2, S-7 |
| A-3b | Which parent-job flag "permits breakaway" | UNVERIFIED (U1) | S-1, S-3 |
| A-3c | The B3/B4 chain rule governs explicit `CREATE_BREAKAWAY_FROM_JOB` | UNVERIFIED (U14) | S-4, S-3, S-23 |
| A-4 | Lists and accounting include child jobs | VERIFIED (documentation) | S-5, S-2, S-1 |
| A-5 | An unnamed job handle reaches others only through duplication | Unnamed jobs cannot be opened: VERIFIED (S-2). "Only through duplication": **UNVERIFIED**. Whether a third party actually holds one: **unknown** | S-2 |
| A-6 | `SystemExtendedHandleInformation` works without elevation | UNVERIFIED (not documented on S-14a) | S-14a |
| A-7 | `PROCESS_DUP_HANDLE` duplication succeeds | Requirement VERIFIED; success **UNVERIFIED** | S-17, S-18 |
| A-8 | `ObjectTypesInformation` | UNVERIFIED (not among S-14c's documented classes) | S-14c |
| A-10 | `HandleCount` is the number of handles | Wording VERIFIED; API stability **UNVERIFIED** | S-15, S-14c |
| A-11 / A-14 | `IsProcessInJob` with nested jobs | UNVERIFIED (U2, U20) | S-9 |
| A-12 | `CompareObjectHandles` needs no specific rights; Windows 10 / Server 2016 or later | VERIFIED | S-16 |
| A-13 (extended) | Timestamps recorded by different processes (holder, observer) are comparable to the precision the P2-6 200 ms rule needs | UNVERIFIED (not consulted) | — |
| A-15 | WMI filtered queries complete | UNVERIFIED; bounded only by G16 | — |
| A-16 | `uv_os_getppid` is fixed at creation | VERIFIED (bundled source) | S-31 |
| A-16b | Node's `process.ppid` → `uv_os_getppid` | UNVERIFIED | — |
| A-17 | Kill-on-close at the last handle, including child jobs | VERIFIED; **conditional on last-handle ownership**; promptness **UNVERIFIED** | S-2, S-1, S-3 |
| A-18 | `TerminateProcess` runs no JavaScript exit handlers | UNVERIFIED | — |
| A-19 | Assignment of a process already in a job | Rule VERIFIED; success on this host **UNVERIFIED** | S-7, S-1 |
| A-20 | `ActiveProcesses` drops only after the exit and the release of every reference | VERIFIED | S-6 only |
| A-21 / U3 | Exited but referenced processes appear in the list | UNVERIFIED | S-5 |
| A-22 | Completeness test; `ERROR_MORE_DATA` | Test VERIFIED; error code **UNVERIFIED** | S-5 |
| A-23 | An open handle prevents PID reuse | UNVERIFIED (not relied on) | S-20, S-21 |
| A-24 | `CreationDate` precision | UNVERIFIED (not stated) | S-21 |
| A-25 | `GetProcessTimes` with limited-query rights; 100 ns units | VERIFIED | S-22 |
| A-26 | Unmarked processes occur | UNVERIFIED (host-specific) | — |
| A-27 | `windowsHide` mapping | VERIFIED | S-30, S-32, S-33 |
| A-28 | Default association; `Win32_Process.Create` exception | VERIFIED | S-7, S-2 |
| A-29 | `TerminateJobObject` scope; timing | Scope VERIFIED; timing **UNVERIFIED** | S-10, S-12 |
| A-30 | `uv_kill` signal 0; Node mapping | libuv VERIFIED; mapping **UNVERIFIED** | S-30 |
| A-31 | Grandchild assignment beneath a job the process is not in | UNVERIFIED | S-1, S-30 |
| A-32 | Silent breakaway from L at creation, then re-assignment | VERIFIED by documentation plus source; runtime **UNVERIFIED** | S-3, S-30 |
| A-33 | Process termination closes all of the process's open handles | VERIFIED | S-11 |
| A-33b | Handles are closed before the process object signals | UNVERIFIED (U16) | S-11, S-12 |
| A-34 | The Node parent holds the child's handle from spawn until the close path completes | VERIFIED in `process.c` and `onexit`; the `uv_close` dispatch and its timing **UNVERIFIED** | S-30, S-33 |
| A-35 | Detached plus inherited stdio allowed; no `CREATE_NO_WINDOW` | Flag rule VERIFIED; the combination **UNVERIFIED** | S-30 |
| A-36 | Host command teardown does not end detached descendants | UNVERIFIED (host-specific) | — |
| A-37 | A matching `TotalProcesses` means no unobserved joiner to J | VERIFIED for J only, subject to A-41 | S-6 |
| A-38 | Terminating a process does not terminate its children | VERIFIED | S-11 |
| A-39 | Terminating **another** process is asynchronous; wait on the handle | VERIFIED | S-12 |
| A-40 | A Rule O omission establishes non-association with J and its child jobs from creation until the second read | VERIFIED as a documentation inference; runtime **UNVERIFIED** | S-5, S-2 |
| A-41 | `TotalProcesses` counts each process once, even when it is associated with J and later with a child job of J | UNVERIFIED (U21) | S-6, S-2, S-1 |
| A-42 | `IsProcessInJob(J)` returns TRUE for members of J's child jobs | UNVERIFIED (U2, U20) | S-9 |
| A-43 | The G16 structure (worker threads, sliced bounded waits by a supervisor, an in-process monitor thread) acts on deadlines and G6 limits as specified while the supervisor is responsive | UNVERIFIED: design specification; no documentation consulted; runtime not tested | — |
| A-44 | The Win32, NT and WMI calls used here have an upper bound on their duration | **Not established.** No documentation consulted states such a bound. | — |
| **A-45** | The observer can read `ready-to-crash` and reach the termination call within 200 ms of M5-c's start | UNVERIFIED. If it cannot, the gap-too-large path follows (INCONCLUSIVE, no crash); no safety relaxation. | — |
| **A-46** | A 90 s cleanup allowance suffices for the cleanup of up to 10 marked and 5 unmarked processes | UNVERIFIED (U26) | — |

## 10. Unresolved issues that documentation alone cannot settle

| # | Issue | Consequence |
|---|---|---|
| U1 | Which parent-job flag permits a silent breakaway to continue | Outer-job effects cannot be attributed |
| U2 | `IsProcessInJob` with nested jobs | M2 stays secondary (Rule M) |
| U3 | Exited but referenced processes in lists | Count comparisons only before exits; settlement may be AMBIGUOUS |
| U4 | `CreationDate` precision | Identity may fail closed systematically |
| U5 | Whether unmarked processes occur | INCONCLUSIVE risk |
| U6 / A-31 | Grandchild assignment | Silent non-assignment or member abort |
| U7 | Host outer jobs | Host exit not covered |
| U8 | Unknown holders of job handles, including after the known holder has gone | FAIL unreachable in P1-2 and P2-6. After P2-6's crash, no known or accessible handle remains, but an unknown one cannot be excluded (R33). |
| U9 | `TerminateJobObject` timing | Stage X always waits |
| U10 | M3 viability | Optional only |
| U11 | Node's `ppid` and `kill` mapping | P1-5A describes the mock's observed behaviour |
| U12 (updated) | Cross-process clocks | The P2-6 final-read-to-crash interval compares holder and observer timestamps (A-13); clock caveat in every P2-6 report (Q-R21) |
| U13 | Observer survival | G6, G16 |
| U14 | Explicit breakaway in nested chains; `CreateProcess` failure mode and error code | P2-2 failures INCONCLUSIVE |
| U15 | Timing of the Node parent's handle close after a child's exit | R1 relies on the parent's exit |
| U16 | Whether a process's handles are already closed when its process object signals | Two settlement reads; AMBIGUOUS → UNVERIFIED; in P2-6, when the holder's J handle actually closes cannot be bounded |
| U17 | Whether P2-5′ is valid | P2-5 stays suspended |
| U18 | Short-lived or unlinked unmarked processes | Never excluded |
| U19 | Host command teardown | P1-3 FAIL unreachable; deaths INCONCLUSIVE |
| U20 | If M2 returns NO for members of J's child jobs, members of L(T) and L(C5) give listed-with-NO disagreements | PASS may be unreachable from P2-1 on (Q-R13) |
| U21 | `TotalProcesses` counting for a process associated first with J and then with a child job | Rule L step 4 may fail closed systematically |
| U22 | A survivor that X-T cannot end has no permitted route | Cleanup UNVERIFIED; the process may run until its self-expiry; the series stops |
| U23 (updated) | If the observer's supervisor thread, or the whole observer process, stops making progress, nothing inside the plan can act on the measurement limit, the cleanup allowance or the G16 deadlines. A same-thread timer cannot interrupt a blocked call, and no external enforcer is approved. | Detected at best by the monitor thread or the operator rule at T0 + 270 s; INCONCLUSIVE with cleanup UNVERIFIED |
| U24 | A stuck observer (or a stuck DLL tool other than through the observer's X-T) has no permitted termination route | It may remain until the user acts outside this plan; Q-R19 |
| U25 | Whether a worker blocked inside a call delays its process's exit, its self-expiry, or its termination by X-T | Possible X-T failures → UNVERIFIED; in-process self-expiry is only a backstop |
| **U26** | Whether the 90 s cleanup allowance suffices for a worst-case cleanup | Possible systematic UNVERIFIED (R38; Q-R22) |

## 11. Questions requiring reviewer decisions

All of these are open. None is answered here.

- **Q-R1.** Accept that FAIL is **not reachable** in P1-2, P1-3 and P2-6, with labelled INCONCLUSIVE results instead? Or ask for a future documentation proposal (for example a throwaway "keeper", so the Bash command does not end when the session is killed in P1-3)?
- **Q-R2.** Accept the P2-2 premise (a detached launcher whose immediate job is J-consistent) and its last place in the binding order?
- **Q-R3.** Accept stage R0, G15 and the stage R result name "KNOWN REFERENCES RELEASED; R0 UNKNOWN RECORDED", as the basis for EXITS CONFIRMED in P1 and P2-0?
- **Q-R4.** Accept that H1a must hold in **both** P1-1 variants, including Stage V in both?
- **Q-R5.** The binding order in §6.
- **Q-R6.** If exact `CreationDate` matching fails systematically, may a tolerance be considered in a later revision (U4)?
- **Q-R7.** Is M3 needed at all?
- **Q-R8.** Should P2-5′ be developed further, or should P2-5 be dropped?
- **Q-R9.** The approval policy for the C# precompilation step (G2).
- **Q-R10.** The allowlist of image paths for verified-unmarked processes (§3.4).
- **Q-R11 (extended).** The timings:
  - G6: self-expiry 90 s; planned step 60 s; **measurement limit 150 s; cleanup allowance 90 s**;
  - stage X 10 s; X-T wait 10 s; R1 5 s; settlement 500 ms; the 5 s observation windows; 3 s;
  - P2-6's 200 ms final-read rule;
  - G16: 10 s operation deadline, 1 s wait slices, 20 s supervisor-stall limit, 5 s holder-heartbeat limit, **operator rule at T0 + 270 s**.
- **Q-R12.** Accept V-4: a FAIL is reported even when cleanup is UNVERIFIED, but the whole series still stops (G10(f))? The alternative is to downgrade such a FAIL to INCONCLUSIVE.
- **Q-R13.** Accept that a listed-with-M2-NO disagreement stays INCONCLUSIVE, knowing it may make PASS unreachable from P2-1 onwards (U20)?
- **Q-R14.** Accept procedure X-T as the only individual-termination route (descendants before ancestors; no other route after a failure; survivor cleanup before the starter's R1 exit)?
- **Q-R15.** Accept the R1 NOT APPLICABLE criterion, and that only P1-0 meets it?
- **Q-R16.** P2-2 "CONTROL CHILD OUTSIDE J": keep it as INCONCLUSIVE, or classify it as FAIL?
- **Q-R17 (open, unchanged).** Accept E6 (P2-3 after P2-1 FAIL)? Specifically:
  - its conditions (any P2-1 FAIL type, with P2-1 cleanup VERIFIED);
  - its rationale;
  - that it can extend only to P2-4 in P2-3's start mode, and only when named.

  The alternative is to drop E6.
- **Q-R18 (open, unchanged).** Accept G16 as the timeout mechanism, knowing that it is an **unverified design specification** (A-43), that call durations are not documented as bounded (A-44), and that a stalled supervisor or process cannot be enforced against from within the plan (U23)?
- **Q-R19 (open, unchanged).** If the observer (or another DLL tool) is stuck, may anyone end it, and how? Currently: **no permitted route** in this plan. Any route (an external watchdog, a helper process, an operator procedure) would need its own proposal, review and approval; none is proposed here.
- **Q-R20 (extended).** Accept EXITS CONFIRMED (with the scope sentence) for post-crash P2-6 and for P2-6's holder-lost and holder-unresponsive paths, with the stated residual that an unknown handle may keep J and undiscovered members alive (R33)?
- **Q-R21 (new).** Accept the P2-6 200 ms rule as defined (M5-c start → termination call time, compared across two processes), with the clock caveat (A-13)? The alternative is to treat the rule as unmet unless clock comparability is established, which would make P2-6 PASS unreachable.
- **Q-R22 (new).** Accept the separate cleanup allowance (G6(f)), with its behaviour on overrun: UNVERIFIED is final, the remaining cleanup steps continue unchanged, and there are no retries?
- **Standing:**
  - one approval per experiment ID;
  - results stay in the scratchpad;
  - no P1/P2 result counts for P3, G3, Session 3 or G4;
  - script-text review is a separate step that comes only after documentation acceptance.

## 12. What Revision 9 still cannot prove

Even with every experiment passing, this plan cannot prove:
- P3;
- anything about the real harness code;
- outer-job limits, host exit, or host command teardown;
- that SV's job **is** L(P) (model-consistent only);
- discovery of every short-lived or unlinked process;
- the absence of unknown references. Cleanup is VERIFIED only within the §3.4 limits; R0 and R3 stay UNKNOWN; P1, P2-0 and post-crash P2-6 reach at most EXITS CONFIRMED, which covers only verified members of V;
- that no third-party job handle existed at any instant, so P1-2 and P2-6 are "observed", never proven;
- after P2-6's crash: that J was destroyed, or that no unknown handle to it remains;
- when the holder's J handle actually closed, relative to the final M5 reading; only the termination call time is bounded;
- the cause of any Rule O omission;
- explicit breakaway semantics in nested chains, if P2-2 ends INCONCLUSIVE;
- pipe behaviour (P2-5 suspended);
- that the PID check is safe against PID reuse;
- that the G16 deadlines, the measurement limit or the cleanup allowance are enforced at runtime; they are conditional, supervisor-checked limits, not hard deadlines;
- anything at all if the observer's supervisor or process stalls;
- behaviour on other machines or versions;
- behaviour under severe memory pressure.

No runtime behaviour has been verified. All documentation evidence in this plan is documentation evidence, not runtime evidence.

## Appendix S — Sources

Unchanged from Revisions 7 and 8; no new sources were consulted for Revision 9. The G6 timing revision and the P2-6 timing rule rely only on T2, U12, U16 and stated design choices.

### Microsoft Learn

All Microsoft Learn pages below returned HTTP 200 in this review chain. Headings are the nearest preceding heading on the page. "Intro text" means text under the page title (H1) before the first H2.

| Key | Full URL | Exact location → claim |
|---|---|---|
| S-1 | https://learn.microsoft.com/en-us/windows/win32/procthread/nested-jobs | "Nested Job Hierarchies" → J2 nesting by default. "Creating a Nested Job Hierarchy" → B4 chain rule; J2 ordering. "Job Limits and Notifications for Nested Jobs" → effective limits (read in an earlier fetch; breakaway not listed there). "Resource Accounting for Nested Jobs" → J4 aggregation. "Termination of Nested Jobs" → T4. |
| S-2 | https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects | "Creating Jobs" → the association cannot be broken; more than one job in a hierarchy (J1). "Managing Processes in Jobs" → the `Win32_Process.Create` parenthesis (J1); the parent-job breakaway sentence (B4). "Resource Accounting for Jobs" → J4 aggregation. "Managing Job Objects" → T3; T5 ("Only named job objects can be opened."). |
| S-3 | https://learn.microsoft.com/en-us/windows/win32/api/winnt/ns-winnt-jobobject_basic_limit_information | "Members" > `LimitFlags` table → B2 (0x00000800), B3 (0x00001000), `KILL_ON_JOB_CLOSE` (0x00002000, "Causes all processes associated with the job to terminate when the last handle to the job is closed."). "Remarks" → conditional active-count sentence ("If the limit is exceeded…"); **not used for the general claim**. |
| S-4 | https://learn.microsoft.com/en-us/windows/win32/procthread/process-creation-flags | "Flags" (table row `CREATE_BREAKAWAY_FROM_JOB`, 0x01000000) → B1 |
| S-5 | https://learn.microsoft.com/en-us/windows/win32/api/winnt/ns-winnt-jobobject_basic_process_id_list | Intro text → nested list sentence (J3, Rule O). "Members" > `NumberOfAssignedProcesses`, `NumberOfProcessIdsInList` → rule L step 1. |
| S-6 | https://learn.microsoft.com/en-us/windows/win32/api/winnt/ns-winnt-jobobject_basic_accounting_information | "Members" > `ActiveProcesses` → J4, A-20. "Members" > `TotalProcesses` → J4, rule L step 4, A-37. |
| S-7 | https://learn.microsoft.com/en-us/windows/win32/api/jobapi2/nf-jobapi2-assignprocesstojobobject | "Parameters" > `hJob` → `JOB_OBJECT_ASSIGN_PROCESS`. "Parameters" > `hProcess` → `PROCESS_SET_QUOTA` and `PROCESS_TERMINATE`; empty-or-hierarchy; no UI limits (J2). "Remarks" → default association (J1). |
| S-8 | https://learn.microsoft.com/en-us/windows/win32/api/jobapi2/nf-jobapi2-queryinformationjobobject | "Parameters" > `hJob` → the immediate job when nested (J5, SV) |
| S-9 | https://learn.microsoft.com/en-us/windows/win32/api/jobapi/nf-jobapi-isprocessinjob | "Parameters" > `JobHandle` → NULL means any job; `JOB_OBJECT_QUERY`. "Parameters" > `ProcessHandle` → query rights. "Remarks" → "An application cannot obtain a handle to the job object in which it is running unless it has the name of the job object." No nested semantics for a non-NULL job (U2). |
| S-10 | https://learn.microsoft.com/en-us/windows/win32/api/jobapi2/nf-jobapi2-terminatejobobject | Intro text → "If the job is nested, this function terminates all processes currently associated with the job and all of its child jobs in the hierarchy." "Parameters" > `hJob` → `JOB_OBJECT_TERMINATE`; each process handle needs `PROCESS_TERMINATE`. |
| S-11 | https://learn.microsoft.com/en-us/windows/win32/procthread/terminating-a-process | Intro text, before "How Processes are Terminated" → T1, A-33, A-38 |
| S-12 | https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-terminateprocess | "Remarks" → the three sentences of T2 (the self-termination condition, "Otherwise…asynchronous", `WaitForSingleObject`); A-39 |
| S-13 | https://learn.microsoft.com/en-us/windows/win32/api/handleapi/nf-handleapi-closehandle | "Remarks" → T5 removal after the last handle |
| S-14a | https://learn.microsoft.com/en-us/windows/win32/api/winternl/nf-winternl-ntquerysysteminformation | Intro text → "may be altered or unavailable in future versions of Windows". "Parameters" > `SystemInformationClass` → documented values (`SystemExtendedHandleInformation` absent from the page). "Remarks" → "changed or removed" sentence. |
| S-14b | https://learn.microsoft.com/en-us/windows/win32/api/winternl/nf-winternl-ntqueryinformationprocess | Intro text → the same warning. "Parameters" > `ProcessInformationClass` table (`ProcessHandleInformation` absent from the page). "Remarks" → "changed or removed" sentence. |
| S-14c | https://learn.microsoft.com/en-us/windows/win32/api/winternl/nf-winternl-ntqueryobject | Intro text → "This function may be changed or removed from Windows without further notice." "Parameters" > `ObjectInformationClass` → only `ObjectBasicInformation` and `ObjectTypeInformation` are documented. "Remarks" → "the number of open handles to the object (HandleCount)". |
| S-15 | https://learn.microsoft.com/en-us/windows-hardware/drivers/ddi/ntifs/ns-ntifs-_public_object_basic_information | "Members" > `HandleCount` → "Specifies the number of handles to the object." (M5, A-10) |
| S-16 | https://learn.microsoft.com/en-us/windows/win32/api/handleapi/nf-handleapi-compareobjecthandles | "Remarks" → no specific access rights required. "Requirements" → Windows 10; Windows Server 2016 (A-12). |
| S-17 | https://learn.microsoft.com/en-us/windows/win32/api/handleapi/nf-handleapi-duplicatehandle | "Parameters" > `hSourceProcessHandle` → `PROCESS_DUP_HANDLE`. "Parameters" > `dwOptions` → `DUPLICATE_CLOSE_SOURCE`: "Closes the source handle. This occurs regardless of any error status returned." (G14) |
| S-18 | https://learn.microsoft.com/en-us/windows/win32/procthread/process-security-and-access-rights | Intro text: the process-specific rights table → the `PROCESS_QUERY_LIMITED_INFORMATION` row (other rows in the same table were not quoted again); the warning after the table → H-DUP is full control. |
| S-19 | https://learn.microsoft.com/en-us/windows/win32/procthread/job-object-security-and-access-rights | Intro text: rights table rows `JOB_OBJECT_ASSIGN_PROCESS` (0x0001), `JOB_OBJECT_QUERY` (0x0004), `JOB_OBJECT_TERMINATE` (0x0008) |
| S-20 | https://learn.microsoft.com/en-us/windows/win32/procthread/process-handles-and-identifiers | Intro text → "The identifier is valid from the time the process is created until the process has been terminated." |
| S-21 | https://learn.microsoft.com/en-us/windows/win32/cimwin32prov/win32-process | "Members" > "Properties" > `ProcessId` → reuse after termination. `CreationDate` → "Date the process begins executing." (no precision stated). `ParentProcessId` → may refer to a terminated process or a reused identifier (§3.4 step 2). |
| S-22 | https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-getprocesstimes | "Parameters" > `hProcess` → query rights. "Remarks" → `FILETIME`, 100-nanosecond units (A-25). |
| S-23 | https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-createprocessw | "Parameters" > `dwCreationFlags`; the words "job" and "breakaway" do not appear on the page (U14) |

### Node v26.13.0 source (exact tag; read in earlier rounds of this review chain)

| Key | Full URL | Symbols → claims |
|---|---|---|
| S-30 | https://raw.githubusercontent.com/nodejs/node/v26.13.0/deps/uv/src/win/process.c | `uv__init_global_job_handle`, `uv_spawn`, `exit_wait_callback`, `uv__process_proc_exit`, `uv__process_close`, `uv__process_endgame`, `uv_kill` / `uv__kill` → §1.2 items 2–8, 10, 11 |
| S-31 | https://raw.githubusercontent.com/nodejs/node/v26.13.0/deps/uv/src/win/util.c | `uv_os_getppid` → A-16 |
| S-32 | https://raw.githubusercontent.com/nodejs/node/v26.13.0/src/process_wrap.cc | `Spawn` → option mapping |
| S-33 | https://raw.githubusercontent.com/nodejs/node/v26.13.0/lib/internal/child_process.js | `ChildProcess.prototype.spawn` (`spawnFlags`); the `onexit` handler → option mapping; `this._handle.close()` on exit |
| S-34 | https://raw.githubusercontent.com/nodejs/node/v26.13.0/lib/child_process.js | `normalizeSpawnArguments` → `detached` and `windowsHide` fields |
| S-35 | https://raw.githubusercontent.com/nodejs/node/v26.13.0/deps/uv/include/uv/version.h | Version macros → libuv 1.52.1 |

### Host-specific or unverified claims (not upgraded)
- **Host-specific:** A-1h, A-2b, A-26, A-36.
- **Unverified:**
  - A-3b, A-3c;
  - A-5 (the "only through duplication" part, and third-party holders);
  - A-6, A-7 (success), A-8, A-10 (stability), A-11, A-13, A-15, A-16b;
  - A-17 (promptness), A-18, A-19 (success), A-21, A-22 (error code), A-23, A-24;
  - A-29 (timing), A-30 (mapping), A-31, A-32 (runtime);
  - A-33b, A-34 (dispatch and timing), A-35 (combination);
  - A-40 (runtime), A-41, A-42, A-43, A-44, A-45, A-46.

---

## 2. Change log: Revision 8 → Revision 9

| Item | Correction | What changed | Section(s) |
|---|---|---|---|
| F1 | 1 | G6 rewritten (a)–(h): <br>- T0 defined; <br>- the **measurement limit** (150 s) covers only the time before cleanup; Revision 8's "stages X and R count toward the 150 s" is withdrawn; <br>- cleanup begins at the earlier of the normal end or the expired limit; <br>- a separate **cleanup allowance** (90 s) runs from the start of cleanup. | §2 G6 |
| F2 | 1 | Both limits are now stated as **supervisor-checked and conditional on supervisor responsiveness**. They act at most about 10 s late while the supervisor is responsive, and not at all while it is blocked. The plan explicitly claims no hard deadline. G16(e) now refers to G6(g) instead of repeating it. | G6(g), G16(e), §12 |
| F3 | 1 | Cleanup-allowance overrun: an interim record; UNVERIFIED is final; the remaining cleanup steps continue unchanged (one X-T attempt per process, no retries). Added to G13, G16(d) and the Stage V table. | G6(f), G13, G16(d), §3.5 |
| F4 | 1 | Operator rule recalculated: T0 + 270 s (150 + 90 + 30 margin), replacing Revision 8's T0 + 180 s, which no longer matched the separate allowance. Late records never change the status. It still terminates nothing. | G16(g), §7, R34 |
| F5 | 1 (consistency) | The supervisor now waits in **1 s slices**, writing a heartbeat line between slices. Revision 8's 1 s holder heartbeat could not be written while the supervisor waited up to 10 s on a worker. | G16(a), §4 (`jobholder`), R39 |
| F6 | 2 | P2-6's M5 readings named M5-a, M5-b and M5-c. All must read 1. **The 200 ms applies only from the start of M5-c to the crash instant**, not between readings. The crash instant is defined. A crash sequence with a pre-crash check is added, plus a post-crash check with the new outcome **INCONCLUSIVE "FINAL-READ GAP NOT MET"**. Intervals that are recorded but not part of the rule are named. Clock caveat added. | P2-6, H-TERM row, §4 |
| F7 | 2 | Evidence checklist: every M5 timestamp, the pre-crash check, the termination call time, the rule interval and the informational intervals. | §7 |
| F8 | 2 | The unknown-third-party limitation is kept and extended to the ≤ 200 ms interval and the asynchronous-termination window. | P2-6 limits, §12 |
| F9 | gap fill | P2-6's holder-lost and holder-unresponsive paths placed explicitly under V-2. Revision 8 classified neither under V-1 or V-2. Their verdict is INCONCLUSIVE in every case. | §3.5 V-2, P2-6, Q-R20 |
| F10 | consistency | §3.4 ticks start 1 s after the previous tick completes. Revision 8's "every 1 s" could not hold with 10 s query deadlines. | §3.4 |
| F11 | clarity | E6 conditions name all three P2-1 FAIL types explicitly. No change in substance. | §2 E6 |
| F12 | registers | New A-45 and A-46; A-13 extended; U12, U16 and U23 updated; new U26; new R37–R39; R34 updated; Q-R11 and Q-R20 extended; new Q-R21 and Q-R22. G16 is labelled as an unverified design specification at the top of its text. | §2, §8–§11 |

**Preserved unchanged:**
- E6 and its restrictions, and P2-1's FAIL handling;
- the known-versus-unknown handle language;
- the EXITS CONFIRMED scope sentence;
- G16's design (it is now labelled more prominently);
- U23 and U24;
- no route for ending a stuck observer;
- experiment IDs, binding order and prerequisites;
- the one-approval rule;
- the P3, G3, Session 3 and G4 prohibitions.

No external watchdog, helper process, operator kill procedure or other recovery mechanism was added.

---

## 3. Register changes (the complete registers are §8–§11)

| Register | Entry | Change |
|---|---|---|
| Assumptions | A-13 | Extended to cross-process timestamps for the P2-6 rule |
| Assumptions | A-43 | Now names sliced waits and the G6 limits |
| Assumptions | **A-45** | New: the observer can reach the crash call within 200 ms (UNVERIFIED; if not, no crash) |
| Assumptions | **A-46** | New: the 90 s cleanup allowance is enough (UNVERIFIED) |
| Risks | R34 | Updated to the measurement limit, cleanup allowance and T0 + 270 s |
| Risks | **R37, R38, R39** | New: cross-process clock for 200 ms; allowance too short; heartbeat slicing and blocked writes |
| Unresolved | U12, U16, U23 | Updated (P2-6 clocks; handle-close timing; both G6 limits) |
| Unresolved | **U26** | New: the cleanup allowance may be too short |
| Decisions | Q-R11 | Extended with the G6 limits, slices and the operator time |
| Decisions | Q-R17, Q-R18, Q-R19 | **Kept open, not answered** |
| Decisions | Q-R20 | Extended to P2-6's holder-lost and holder-unresponsive paths |
| Decisions | **Q-R21, Q-R22** | New: the P2-6 clock basis; the cleanup-allowance overrun behaviour |

---

## 4. Remaining internal contradictions and design limitations

**Internal contradictions found and not resolved:** none that I identified after this pass.

These two were found during this pass and fixed:
- Revision 8 required a 1 s heartbeat while the supervisor waited for up to 10 s (F5).
- Revision 8 required 1 s discovery ticks while queries could take up to 10 s (F10).

**Design limitations that remain (recorded, not resolved):**
1. **G16 is not a verified timeout mechanism** (A-43, A-44). No call used here is documented to return within a bounded time. Both G6 limits are conditional on a responsive supervisor.
2. **A stalled observer cannot be enforced against within the plan** (U23). It also cannot be ended by any permitted route (U24, Q-R19). The result in that case is INCONCLUSIVE with cleanup UNVERIFIED.
3. **The P2-6 200 ms rule compares two processes' timestamps** (A-13, U12, Q-R21). When the holder's J handle actually closes after the termination call cannot be bounded (T2, U16).
4. **An unknown third-party handle to J can never be excluded** (U8, R33). This is why P2-6 FAIL is unreachable and EXITS CONFIRMED carries its scope sentence.
5. **M2's nested semantics may make every P2 PASS unreachable** (U20, Q-R13).
6. **`TotalProcesses` under nested re-association may fail closed systematically** (U21).
7. **The 90 s cleanup allowance may be too short for a worst-case cleanup** (U26, Q-R22).
8. **Blocked workers may delay process exit or termination** (U25).
9. All §10 items carried over: U1–U7, U9–U11, U13–U15, U17–U19 and U22.

---

## 5. Final verdict

**READY FOR ANOTHER DOCUMENTATION REVIEW.**

- This is documentation review only. Revision 9 is not accepted, and it is not ready for script-text review.
- Reviewer decisions Q-R1 to Q-R22 are open. Q-R17, Q-R18 and Q-R19 are deliberately left unanswered.
- G16 remains an unverified design specification.
- No permitted termination route exists for a stuck observer.

## Authorization statement

- Script-text review: NOT AUTHORIZED.
- Script writing: NOT AUTHORIZED.
- Experiments, probes, and commands: NOT AUTHORIZED.
- P1/P2 execution: NOT AUTHORIZED.
- G3: NOT APPROVED.
- Session 3: UNAUTHORIZED.
- G4: UNAUTHORIZED.
- P1/P2 results must never be represented as evidence for P3.

**Next step:** send Revision 9 to ChatGPT for review. Ask about the two new questions together with the open timing values: Q-R21 (whether the P2-6 timing rule may compare two processes' clocks) and Q-R22 (the cleanup-allowance overrun behaviour).
