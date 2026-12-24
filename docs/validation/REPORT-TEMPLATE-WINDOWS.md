# Windows Manual Validation Report Template

Do not include names, email addresses, usernames, local paths, or paper titles in this report.

Use this template to report what works when running ScribeTrace on a Windows machine alongside Zotero 7. Replace bracketed placeholders and tick `[x]` for each result.

## Environment

- **Windows version:** `[e.g. Windows 11 24H2 (OS Build 26100)]`
- **Zotero 7 version:** `[e.g. Zotero 7.0.15]`
- **ScribeTrace build name:** `[e.g. ScribeTrace_0.2.2_x64-setup.exe or ScribeTrace_0.2.2_x64_en-US.msi]`
- **Date tested (YYYY-MM-DD):** `[YYYY-MM-DD]`

## §3 Setup in three steps

| Step | Check | Pass | Fail | Notes (no personal data) |
|---|---|---|---|---|
| 3.1 | In Zotero, open **Settings → Advanced** and tick **"Allow other applications on this computer to communicate with Zotero"**. Confirm exact menu path and label match. | [ ] | [ ] | |
| 3.2 | Choose a project folder in ScribeTrace and confirm `.scribetrace` is created inside it without modifying existing files. | [ ] | [ ] | |
| 3.3 | Press **Connect to Zotero** and confirm status shows `"Connected, N papers."` (or an accurate error with **Check again**, never retrying automatically). | [ ] | [ ] | |

## §4 Everyday use

| Step | Check | Pass | Fail | Notes (no personal data) |
|---|---|---|---|---|
| 4.1 | **Import:** pick a paper (do not write its title here) and press **Import marks**; confirm a paper with no marks displays `"No marks in Zotero yet"`. | [ ] | [ ] | |
| 4.2 | **Refresh:** add or edit a mark in Zotero, press **Refresh**, confirm a new milestone is saved; press **Refresh** again with no changes and confirm nothing-changed notice appears. | [ ] | [ ] | |
| 4.3 | **Look back:** open **Timeline**, compare two milestones, verify added/removed/edited counts and note changes display clearly and marks remain read-only. | [ ] | [ ] | |
| 4.4 | **Copy a quote:** press **Copy as quote** on a mark and confirm quote text, citation key (or fallback), and link copy cleanly. | [ ] | [ ] | |
| 4.5 | **Open a paper:** verify **Open DOI page**, **Open PDF in Zotero**, and **Show in Zotero** prompt for confirmation or disable cleanly when a DOI/Zotero link is missing. | [ ] | [ ] | |

## Overall result

- **Summary:** [ ] Ready · [ ] Works with minor issues · [ ] Blocked
- **Errors or unexpected behavior (quote exact UI message only, no paper text or file paths):**
  - `[none / describe]`
