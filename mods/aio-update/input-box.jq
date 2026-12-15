# Screen text of a Claude Code terminal -> what stands in its input box ("" when empty or no box is shown).
# The box is what lies between the last two horizontal rules; its first line starts with the prompt mark.
split("\n") as $l
| [range(0; $l | length) | select($l[.] | test("^\\s*─{3,}"))] as $r
| if ($r | length) < 2 then "" else $l[$r[-2] + 1:$r[-1]] | join(" ") | sub("^[\\s ]*❯"; "") | gsub("^[\\s ]+|[\\s ]+$"; "") end
