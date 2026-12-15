# Notes

The Notes place lists build notes newest first, each with a title and a summary, and each title opens its note.

## Sub-features

- `notes-list` the index lists every note in `src/content/notes/` with its title.
- `notes-open` choosing a title opens the note with `data-view` `note`.
- `notes-rss` the RSS feed lists the same notes.

## How to get to it (user POV)

- Choose `Notes` in the `Places` navigation, or open `/notes/`.
- Open `/rss.xml` in a feed reader.

## Driving it with drive.mjs

Preconditions:

- The baseline in the README holds, and the site has at least one note.

- **List.** Run `drive.mjs /notes/ --out "$OUT" --name notes`. `notes.aria.txt` has a link for each note title, such as `Frames, not crops` and `Why the viewfinder rotates`.
- **Open.** Run `drive.mjs /notes/ --out "$OUT" --name note-open --step 'click:link:Frames, not crops' --step 'wait:document.body.dataset.view==="note"'`. The wait passes and the screenshot shows the note's heading.
- **Feed.** Run `curl -s http://127.0.0.1:4399/rss.xml`. Each note title appears in an `<item>`.

## Gotchas

- Note titles come from each file's frontmatter. A fork with different notes must update the names in this file.
