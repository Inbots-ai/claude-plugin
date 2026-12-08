// Test-only: prints the owner pid the waiter would find when started the way the test starts this file.
import { findOwnerPid, readProcess } from "../../scripts/owner-pid.ts";

process.stdout.write(String(findOwnerPid(process.ppid, readProcess)));
