// Replace this adapter so timeout and cancellation target the actual worker.
import { readFileSync } from "node:fs";
import { z } from "zod";

const [path, separator, prompt] = process.argv.slice(2);
if (separator !== "--" || !prompt) throw new Error("Missing worker prompt");
if (!process.execve) throw new Error("Registered workers require Node 22.15+ on Linux or macOS");
const argv = z.array(z.string()).min(1).parse(JSON.parse(readFileSync(path, "utf8")));
if (!argv[0] || argv[0].startsWith("-") || argv[0].includes("=")) throw new Error("Invalid worker command");
process.execve("/usr/bin/env", ["env", ...argv, prompt], process.env);
