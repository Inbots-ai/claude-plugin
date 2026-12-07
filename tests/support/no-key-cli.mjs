// A CLI stand-in whose `agent setup --new-key` succeeds but prints nothing usable as a key.
process.stdout.write("first line\nsecond line\n");
process.exit(0);
