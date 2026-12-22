# Is the input box of a Codex or Antigravity terminal empty? Both show grey example text there, which looks like typed
# text. So a letter "x" was typed: [screen before, screen after] -> true when one changed line is now just the prompt
# mark and that x, with no text below it. Anything else (a draft, no box, an unknown layout) is false: not sure, so wait.
def bare: gsub("[\\s│┃|\u00a0]+"; " ") | gsub("^ | $"; "");
(.[0] | split("\n")) as $a | (.[1] | split("\n")) as $b
| any(range(0; $b | length); . as $i
    | $a[$i] != $b[$i] and ($b[$i] | bare | test("^[>›❯] x$")) and (($b[$i + 1] // "") | test("[\\p{L}\\p{N}]") | not))
