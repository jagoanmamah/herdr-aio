# Herdr terminal info -> shell command that resumes session $sid with the flags claude was started with.
# $flags: from claude-flags.jq. Left out: the first prompt (it would be sent a second time) and every flag that
# picks a session. A flag `claude --help` does not list keeps the word after it, as that may be its value.
# Other agents pass $spec: {cmd: [...] (already names the session), drop: [flags left out], argv: true for a JSON
# array instead of a shell command}.
($ARGS.named.spec // null) as $spec
| ($spec.drop // ["--resume", "-r", "--continue", "-c", "--session-id", "--fork-session", "--from-pr", "--teleport"]) as $drop
| [.foreground.argv[1:][]] as $a
| reduce range(0; $a | length) as $i ({out: [], take: "bool", keep: true, end: false};
    $a[$i] as $w
    | if .end then .
      elif .take == "one" then (if .keep then .out += [$w] else . end) | .take = "bool"
      elif $w == "--" then .end = true
      elif ($w | startswith("-")) then
        ($w | split("=")[0]) as $name
        | .keep = (($drop | index($name)) == null)
        | .take = (if $w | test("^--[^=]+=") then "bool" else ($flags[$name] // "opt") end)
        | if .keep then .out += [$w] else . end
      elif .take == "opt" or .take == "many" then
        (if .keep then .out += [$w] else . end) | if .take == "opt" then .take = "bool" else . end
      else . end)
| (if $spec then $spec.cmd + .out else ["claude"] + .out + ["--resume", $sid] end) | if $spec.argv then tojson else map(@sh) | join(" ") end
