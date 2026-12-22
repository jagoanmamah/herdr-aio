# argv of a moved Claude agent -> the same, told where its project memory is ($m: that folder). $file: the text of its
# --append-system-prompt-file, if it had one. Claude takes one appended prompt, so the note joins the text you gave.
"This conversation was moved here from another Claude account of the same user." as $first
| "\($first) Its project memory is in \($m) (index: MEMORY.md), not in the memory folder of this account. Read MEMORY.md there before you continue, and save new memories there." as $note
| "--append-system-prompt" as $f
| if any(.[]; contains($first)) then .   # moved before: the first memory folder stays the right one
  else (map(. == $f or startswith($f + "=") or . == $f + "-file" or startswith($f + "-file=")) | index(true)) as $i
  | if $i == null then . + [$f, $note]
    else .[$i] as $w | ($w | contains("=")) as $joined
      | (if $w | startswith($f + "-file") then $file elif $joined then $w[($f | length) + 1:] else .[$i + 1] // "" end) as $text
      | .[:$i] + [$f, "\($text)\n\n\($note)"] + .[$i + (if $joined then 1 else 2 end):]
    end
  end
