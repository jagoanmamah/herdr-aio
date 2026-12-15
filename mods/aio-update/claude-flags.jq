# Raw text of `claude --help` -> {"--model":"one", "--verbose":"bool", "--add-dir":"many", "--debug":"opt", ...}
# one: takes a value; opt: takes one when the next word is not a flag; many: takes every word up to the next flag.
[ split("\n")[] | select(test("^  -")) | .[2:] | split("  ")[0] as $spec
  | ($spec | if test("\\.\\.\\.[>\\]]") then "many" elif test("<") then "one" elif test("\\[") then "opt" else "bool" end) as $kind
  | ($spec | split(", ")[] | split(" ")[0] | select(startswith("-"))) | {(.): $kind} ] | add // {}
