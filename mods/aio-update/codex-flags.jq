# Raw text of `codex --help` -> {"--model":"one", "--search":"bool", "--image":"many", ...} (see claude-flags.jq)
[ split("\n")[] | select(test("^ {2,6}-[-A-Za-z]")) | sub("^ +"; "") | split("  ")[0] as $spec
  | ($spec | if test(">\\.\\.\\.") then "many" elif test("<") then "one" else "bool" end) as $kind
  | ($spec | split(", ")[] | split(" ")[0] | select(startswith("-"))) | {(.): $kind} ] | add // {}
