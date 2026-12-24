<div align="center">

# File Manager

See, sort and clean up the files uploaded to your Roam graph.

![File Manager in Roam: the Files list, a picture shown larger, sorting, search, mentions in the right sidebar, unused files, the delete confirmation and the thumbnail view](https://raw.githubusercontent.com/sweenzor/roam-file-manager/bdd2b20c1b103aeb0be9e69ec342e0eb0699cd33/docs/images/demo.gif)

</div>

Every picture, PDF, recording and video you drop into Roam is stored with your graph, and Roam has no
place to look at them all. File Manager adds one: **Files**, in the left sidebar under **All Pages**. It
lists every file in your blocks in a table that works like All Pages, shows which files no block
mentions any more, and lets you delete the ones you don't want to keep.

Nothing in your graph is changed, and nothing is deleted unless you confirm it.

## Getting started

1. Install **File Manager** from Roam Depot.
2. Click **Files** in the left sidebar, under **All Pages**.

![The Files list in Roam: twelve uploaded files with their type, size, mentions and the date they were added](https://raw.githubusercontent.com/sweenzor/roam-file-manager/bdd2b20c1b103aeb0be9e69ec342e0eb0699cd33/docs/images/files.png)

Roam gives each file's size, upload date and name with the list of the graph's files, so the list opens
at once. Where Roam can't list them (older desktop apps, a local graph in the browser), the first open
fetches them from Roam's file storage, about 75 files a second. A progress bar in the middle of the list
then shows how far it has got, and the list waits, dimmed, until every size is in.

![The list just after it was opened for the first time: dimmed, with a progress bar in the middle and some sizes still to come](https://raw.githubusercontent.com/sweenzor/roam-file-manager/bdd2b20c1b103aeb0be9e69ec342e0eb0699cd33/docs/images/first-open.png)

After that it's all kept on your device, and the list opens at once. The same bar shows for a moment when
a sort takes a while, which only happens with tens of thousands of files.

## The list

| Column | What it shows |
| --- | --- |
| **Name** | The name the file was uploaded with, with its picture, and next to it in grey the page (or pages) it's on. Click the name to open the file. |
| **Type** | PNG, PDF, MP4 and so on. |
| **Size** | How much of your storage the file takes. |
| **Mentions** | How many blocks the file is in. Click the count to [see those blocks](#mentions). |
| **Added** | The day the file was uploaded. |

Above the list, next to the trash, is the number of files in the graph. While a search or a filter narrows
the list it reads as shown / all, as in **5 / 12 Files**.

The eye above the list hides the columns you don't need.

![The Show or Hide Columns menu, with a switch for Type, Size, Mentions and Added](https://raw.githubusercontent.com/sweenzor/roam-file-manager/bdd2b20c1b103aeb0be9e69ec342e0eb0699cd33/docs/images/columns.png)

### Sort

Click a column's heading or its arrows to sort by it. The list starts with the newest files first. Here
it's sorted by **Size**, largest first, which is the quick way to see what takes up your storage.

![The list sorted by size, with the largest file first](https://raw.githubusercontent.com/sweenzor/roam-file-manager/bdd2b20c1b103aeb0be9e69ec342e0eb0699cd33/docs/images/sort.png)

### Search

**Search Files** looks in file names, in types (type `pdf`) and in the names of the pages files are on.
Here `paint` finds the files on the page **Paint and finishes**.

![Searching for paint lists the files on the page Paint and finishes](https://raw.githubusercontent.com/sweenzor/roam-file-manager/bdd2b20c1b103aeb0be9e69ec342e0eb0699cd33/docs/images/search.png)

### Filter, and files nothing uses

The filter narrows the list to **Images**, **PDFs**, **Audio**, **Video** or **Other files**. Its last
switch, **Unused**, lists the files that no block mentions any more: they show **0** under Mentions.

![The filter with Unused switched on: two files with 0 mentions](https://raw.githubusercontent.com/sweenzor/roam-file-manager/bdd2b20c1b103aeb0be9e69ec342e0eb0699cd33/docs/images/unused.png)

When you delete a block that holds an upload, Roam keeps the file in its storage. Those are the files
**Unused** finds, from the first time you open Files: Roam lists every file the graph stores, also the
ones whose block was gone before File Manager was installed.

## Thumbnails

The grid button above the list shows the files as thumbnails: each file's picture with its name, type,
size and mentions. Point at a video for its player: it plays in its thumbnail. Click the button again for the list.

![The files as thumbnails, with the sort button next to the search](https://raw.githubusercontent.com/sweenzor/roam-file-manager/bdd2b20c1b103aeb0be9e69ec342e0eb0699cd33/docs/images/thumbnails.png)

Thumbnails have no column headings, so the sort button next to the search sorts them, by **Added**,
**Size**, **Mentions**, **Type** or name.

## Previews

Hover over a picture, in the list or the thumbnail view, to see it larger: up to 720 pixels a side, as much as the window has room for.

![Hovering over a picture in the list shows it larger](https://raw.githubusercontent.com/sweenzor/roam-file-manager/bdd2b20c1b103aeb0be9e69ec342e0eb0699cd33/docs/images/preview.png)

Hover over a video to play it. It starts without sound, and its controls turn the sound on.

![Hovering over a video in the list plays it in a small player with controls](https://raw.githubusercontent.com/sweenzor/roam-file-manager/bdd2b20c1b103aeb0be9e69ec342e0eb0699cd33/docs/images/video.png)

A video's small picture in the list is a frame of the video itself.

Files your browser can't show by itself get a picture too, and hovering shows it larger:

| File | Its picture |
|---|---|
| **iPhone photos** (HEIC, HEIF) and **TIFF** | The photo. |
| **PDF** | Its first page, drawn with the same PDF reader Roam uses. |
| **Word, Excel, PowerPoint, OpenDocument, Pages, Numbers, Keynote** | The picture of the first page the app saved in the file, if it saved one; otherwise the first lines of text, or the first rows of the first sheet. |
| **Web pages** (html, such as pages saved with SingleFile) | The top of the page, as your browser draws it. Nothing in it runs and nothing is loaded from the web. A page that needs its scripts to show anything shows its words. |
| **Text** (txt, md, csv, tsv, json, code, ...) | The first lines. JSON is laid out. |

Older uploads saved without an extension get their type, size and picture from their first bytes. Pictures
over 1.5 MB, such as big GIFs and phone photos, get a small copy for their thumbnail, made the first time
they come into view and kept on your device; hovering still shows the picture itself.

![Thumbnails of a HEIC photo, a TIFF, a PDF, Word, Excel and PowerPoint files, a web page and text files](https://raw.githubusercontent.com/sweenzor/roam-file-manager/bdd2b20c1b103aeb0be9e69ec342e0eb0699cd33/docs/images/looks.png)

## Mentions

**Mentions** counts the blocks a file is in. Click the count to open those blocks in the right sidebar,
the way All Pages opens a page's mentions. The list stays where it is.

![The blocks that hold a floor plan, open in the right sidebar next to the list](https://raw.githubusercontent.com/sweenzor/roam-file-manager/bdd2b20c1b103aeb0be9e69ec342e0eb0699cd33/docs/images/mentions.png)

## Deleting files

Tick one or more files and press the trash. Roam asks you to confirm, and shows each file with its
picture (for a video, a frame of it), its type and size, and its mentions.

![The confirmation for two files with 0 mentions, asking whether to permanently delete 2 files](https://raw.githubusercontent.com/sweenzor/roam-file-manager/bdd2b20c1b103aeb0be9e69ec342e0eb0699cd33/docs/images/delete.png)

**Deleting is permanent.** The file is removed from Roam's storage and can't be brought back.

| | What deleting does |
| --- | --- |
| **A file with 0 mentions** | It's in none of your blocks, so nothing in your graph changes. |
| **A file that blocks still mention** | The file goes, and those blocks are left as they are: they'll show a broken image or a dead link. The confirmation warns you first, and you have to click the red button. **Enter** doesn't confirm. |
| **A file with 0 mentions that your graph still uses** | It's kept. Just before deleting, File Manager looks at your graph once more: a file that a block mentions by now, that one of Roam's PDF pages still shows, or that a block keeps outside its text (a picture in a drawing, for one) is not deleted, and a message says which files were kept and why. If the graph can't be checked, nothing is deleted. |

![The confirmation for three files that blocks still mention, with a red warning that deleting cannot be undone and that the blocks will be left with broken images and links](https://raw.githubusercontent.com/sweenzor/roam-file-manager/bdd2b20c1b103aeb0be9e69ec342e0eb0699cd33/docs/images/delete-warning.png)

In the confirmation you can hover over a picture or video to see or play it, and click a mentions count to
look at the blocks first: the confirmation closes, nothing is deleted and your ticks stay.

Once you've confirmed, the confirmation stays until the delete has finished. Leaving **Files** meanwhile
stops it before the next file.

## Local graphs

In a local graph Roam's desktop app keeps the files on your computer rather than in Roam's file storage.
File Manager lists them with their mentions, sizes, thumbnails and previews, and finds and deletes unused
ones, as in any graph. This needs Roam's desktop app: a browser doesn't have a local graph's files.

![The Files list in a local graph: the kitchen files the blocks hold, the pictures listed by the names Roam stored them under](https://raw.githubusercontent.com/sweenzor/roam-file-manager/bdd2b20c1b103aeb0be9e69ec342e0eb0699cd33/docs/images/local.png)

| | In a local graph |
| --- | --- |
| **Name** | Roam keeps a local file under the name it stored it as, not the name it was uploaded with, so that's the name listed, as in Roam's **Settings > Attachments**. |
| **Mentions, sort, search, thumbnails, previews** | As in any graph. |
| **0 mentions and deleting** | As in any graph: a file that no block holds shows 0 mentions, and a deleted file is removed from your computer. |

## Encrypted graphs

In an encrypted graph Roam stores every file encrypted, so its address in Roam's file storage gives
nothing to show. File Manager asks Roam for the file itself, which Roam decrypts with your graph's
password, and shows thumbnails and previews as in any graph. Clicking a file's name saves it, decrypted,
as Roam does when you click its link in a block.

![Thumbnails in an encrypted graph: floor plans, paint and worktop samples, a chart, a PDF quote and a spreadsheet's first lines](https://raw.githubusercontent.com/sweenzor/roam-file-manager/bdd2b20c1b103aeb0be9e69ec342e0eb0699cd33/docs/images/encrypted.png)

Each file is read whole to decrypt it, so a large video takes a moment before it plays, and files over
60 MB keep their icon. The thumbnails are kept only while Roam is open, never on your device, so
they're made again after Roam restarts.

## Good to know

<details>
<summary><b>Which unused files it can find</b></summary>

File Manager asks Roam for every file the graph stores (`roamAlphaAPI.file.list`) and reads your blocks,
when Roam starts and every ten minutes after that. A file the graph stores that no block holds shows 0
mentions.

A PDF that one of Roam's PDF pages still shows isn't counted as unused, even when no block mentions it.

In a Roam that can't list a graph's files yet (an older desktop app), File Manager falls back to the files
it has seen: it remembers on your device every file it has seen in a block, and a file shows 0 mentions
when no block holds it any more. Then a file that lost its block before File Manager was installed
doesn't appear.
</details>

<details>
<summary><b>Large graphs</b></summary>

Finding the files means looking through the text of every block, and Roam waits while that happens.
Measured in Roam's desktop app with 2,000 files: opening **Files** holds Roam for about 0.2 seconds on
a graph of 20,000 blocks, 0.6 seconds at 100,000 and 0.8 seconds at 300,000. It happens when you open
**Files**, and every ten minutes at a moment when you aren't typing or clicking.

The look at your graph just before a delete was measured the same way on 300,000 blocks, 1,100 of them
keeping something outside their text: 0.2 seconds for the blocks' text, a millisecond for the PDF
pages, and 0.5 seconds for what blocks keep outside their text, read a hundred blocks at a time. Roam
is held for 0.2 seconds at the longest.
</details>

<details>
<summary><b>Files from other graphs</b></summary>

A file pasted in from another graph is listed, but it's stored with that graph. It can't be ticked or
deleted from here.
</details>

<details>
<summary><b>Videos without a picture</b></summary>

A video's picture is made the first time the video is listed, and kept on your device. It needs your
computer to be able to play the video: a video in a format it can't play (for example an iPhone's HEVC
recording on a computer without HEVC support) keeps the video icon.
</details>

<details>
<summary><b>Photos, PDFs and documents</b></summary>

An iPhone photo (HEIC) or a TIFF is decoded by File Manager itself, on your computer: the decoders
(libheif and UTIF) are part of the extension and start only when such a file is first shown. A PDF's first
page is drawn by the PDF reader Roam ships for its own PDF viewer. A document is read for the picture its
app saved in it, or its first lines. Each picture is made once and kept on your device, like a video's.
</details>

<details>
<summary><b>What's kept, and where</b></summary>

File sizes, upload dates, the pictures made of videos, photos and documents, and the list of files File Manager has seen are kept on your
device, so each computer you use builds its own. Nothing is written to your graph, and nothing is sent
anywhere except to Roam's own file storage, to read a file's size and date and to delete the files you
confirm. In an encrypted graph the pictures made of its files stay in Roam's window and aren't kept. In a local graph it reads the files where Roam's desktop app shows them to Roam, for their
sizes, and nothing leaves your computer.
</details>

## Development

```
npm install
npm test             # unit tests
npm run build        # writes extension.js
node test/help-graph.mjs   # the build in Roam's public help graph, headless (needs Playwright)
```

`extension.js` is committed, and the Tests workflow fails when it differs from a fresh build, so commit it
after every change. `./build.sh` is what Roam Depot runs.

To load a build in Roam: Settings > Roam Depot > enable developer mode, then under Developer Extensions
load this folder, or by URL (the link icon) the build on `main`:

```
https://raw.githubusercontent.com/sweenzor/roam-file-manager/main/
```

Any branch or commit works in place of `main`.
`test/real-roam/run.mjs` runs the build in Roam's desktop app against a hosted test graph; see
`.github/workflows/real-roam.yml`.

The pictures on this page are taken in Roam's desktop app by `test/real-roam/screenshots.mjs`, on files
it draws and uploads itself (`test/real-roam/demo-files.mjs`). Run the **Screenshots** workflow on the
release branch before every release: it commits new pictures to `docs/images` and points this page at
them.
