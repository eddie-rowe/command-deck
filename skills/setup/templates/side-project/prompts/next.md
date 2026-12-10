Tell the owner where the GitHub repository OWNER/REPO stands and what to do next.
It will be read aloud, so use plain sentences under 14 words: no lists, no headings,
no markup. 100 words at most. At most three numbers, rounded.

Read only. Use only gh pr list, gh pr view, gh pr checks, gh issue list,
gh issue view and gh run list, always with --repo OWNER/REPO.

Say, in this order:
1. The bottom line in one sentence: is anything broken on the main branch, and how
   many things need them.
2. Up to three things that need them, as "First.", "Second.", "Third.". For each:
   the fact, then "I recommend" and what to do, then one reason. If one cannot easily
   be taken back (a merge to main, a release, a deleted branch, a data change), add
   "This one is hard to undo."
3. What is closest to done and what it still needs.
4. If a command failed, one sentence starting "I could not verify" that names what
   you could not read. Never guess. A passing check you did not read yourself is
   not passing.
5. End with "Again, the first thing is" and repeat it.
