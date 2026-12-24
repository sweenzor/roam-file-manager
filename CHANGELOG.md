# Changelog

## Unreleased

- Encrypted graphs: thumbnails, the list's pictures, hover previews, videos that play in their tile and the pictures in the delete confirmation, as in any graph. Roam stores an encrypted graph's files encrypted, so they showed their icon before; File Manager now asks Roam for each file decrypted (`roamAlphaAPI.file.get`). Pictures made of an encrypted graph's files are kept only while Roam is open, never on the device. Clicking an encrypted file's name saves it decrypted, as Roam does for its link in a block; before, it opened the encrypted file.

## 0.2.0

- Unused lists every file the graph stores that no block holds, also files whose block was gone before File Manager was installed (Roam's new `roamAlphaAPI.file.list`). Sizes, dates and names of the graph's files come from the same list, so a first open fetches far less.
- Pictures for files the browser can't show by itself, in the thumbnails, the list and the hover preview: iPhone photos (HEIC, HEIF) and TIFF, decoded in the extension (libheif and UTIF, in a worker that starts only when needed); a PDF's first page, drawn with the pdf.js Roam ships; Word, Excel, PowerPoint, OpenDocument and Apple iWork files show the picture they saved of themselves, or their first lines; text files (txt, md, csv, tsv, json, html, code) show their first lines.
- `.jpe`, `.jfif`, `.pjpeg`, `.apng` and other picture extensions count as pictures, and a file with an unknown extension takes its kind from the type Roam's storage gives it. A file named as a picture that the browser can't draw shows its icon, not a broken picture.
- The sort arrows of a sorted column stay beside its name in the narrow list (for example with the right sidebar open); Mentions wrapped them onto a second line.
- Web pages (html) show the top of the page itself in their thumbnail and preview, as the browser draws it: nothing in the page runs and nothing is loaded from the web. A saved page of several MB showed nothing before, because only its first 8 KB (all styles) was read.
- Larger previews: hovering over a thumbnail shows the picture up to 720 pixels a side, as large as the window has room for, beside the file on the side with more room. Tiles in the thumbnail view show it too.
- Pictures over 1.5 MB (big GIFs, phone photos) have a thumbnail in the list too: a small copy, made the first time the file comes into view and kept on the device. Before, they showed the picture icon. Their preview is still the picture itself.
- Older uploads stored without an extension (an id like "S3laNrTD9") show their thumbnail, type and size. Roam's storage doesn't give their details, so the first bytes of the file say what it is.
- An older upload whose own name had a ")" without its "(", such as "Report (6.17.2022).pdf", is read up to its token: it was cut at the ")", so it showed "2022" as its type and no size. A type is never only digits.
- A file whose name has parentheses in it, such as "Report (1).pdf", is read whole: it was cut at the ")", so its type showed the rest of its name, wrapped over the rows below. The type is only ever a short extension, on one line.
- Going to a page with another extension's button, such as the daily-note arrows of Yesterday & Tomorrow, closes Files. The page changed underneath and Files stayed on top.

## 0.1.0

- Files in the left sidebar: every file uploaded to the graph, with type, size, mentions and date added.
- Sort, search and filter. Find files that no block mentions any more.
- The number of files in the graph above the list, and how many of them a search or filter leaves.
- A progress bar in the middle of the list while file sizes are fetched for the first time, and while a long sort runs. The list waits under it.
- Videos show a frame of the video as their picture. Hover over a picture to see it larger, or over a video to play it.
- Delete files, with Roam's confirmation showing each file's picture, mentions and size. Deleting a file that blocks still mention warns that it leaves broken images and can't be undone.
- Thumbnail view: a button next to the filter shows the files as pictures in place of the list. Videos play in their tile, with the player's controls once the pointer is on them.
- Local graphs (Roam's desktop app): Files lists the files a local graph keeps on the computer, finds the ones no block mentions any more, and deletes them through `roamAlphaAPI.file.delete`.
- Deleting goes through `roamAlphaAPI.file.delete` only, and only for files stored right in this graph's own folder. After each delete Roam's file storage is asked whether the file is gone: a file it still has is reported as not deleted.
- The delete confirmation: Enter on a focused button presses that button (Cancel cancels), a held Enter key doesn't confirm, and unloading the extension closes the confirmation.
- Before a file with 0 mentions is deleted, the graph is checked once more: block text, Roam's PDF pages (`:pdf/url`) and block props (where a drawing keeps its pictures), but not the image sizes Roam leaves in props. A file still in use is kept, with a message saying why. If the check fails nothing is deleted. A PDF that a PDF page still shows isn't listed as unused.
- The delete confirmation can't be closed while its delete runs, and leaving Files ends the delete before its next file.
