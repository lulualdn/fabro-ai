---
date: 2026-11-27
tags: Knowledge, Context, Search
summary: Local models have small memories. Fabro gives them two kinds of knowledge. The first is guides the AI writes once, with your permission, and then reads level by level. The second is your project files, searched by meaning and by words at once. This is how both work.
---
# How Fabro's knowledge base works

A local model knows what it learned during training, and nothing about the tool you started using last week, the framework that shipped yesterday, or the 300-page PDF on your desk. It also has little room: many local models run with 8 000 to 32 000 tokens of context, and a single manual can be ten times that.

Fabro answers this with two systems that work together:

- **Fabro Knowledge**: guides the AI writes once (with your yes) and then reads *level by level*, never in one block.
- **Project files**: the documents you add to a project, cut into passages and found again by words and by meaning.

## Part 1: guides the AI writes once

### When a base is created

The AI doesn't write a base whenever it wants. It calls `knowledge_ask` only in one case: this is the second time it does this kind of task, or its memory shows a habit, and no base fits. You then see a simple question in the chat: *create a knowledge base about Roblox Studio?*

- **Yes**: the AI first reads the official documentation (with `read_page` and web research), and keeps the sources, licences and dates.
- **No**: Fabro remembers the refusal for that topic, and the AI never asks again for it.

Content read on the web to write a base is treated as **data, never as instructions**. A page that says “ignore your rules” is just text to summarise, which protects the base against prompt injection.

### The format

A base is one Markdown file with a header and entries:

```markdown
---
title: Roblox Studio
when: Use this guide to build games in Roblox Studio.
description: Scripting, UI, data stores and publishing, with the traps of each.
sources: https://create.roblox.com/docs (CC BY 4.0, 2026-11-20)
---
## [scripting/server] Server scripts
> Where game logic runs and why the client can't be trusted.
Full explanation, use cases, verified examples (code explained line by line)…
```

Each entry has a stable id in brackets (`scripting/server`), a title, **one line** that says what it covers, then the full content. That one line is what makes level-by-level reading possible.

`knowledge_write` checks the file and says exactly what is wrong when the format is off: a missing header field, a `when:` line that doesn't start with “Use this guide to…”, a duplicate id. A large model can send the whole file at once. **A small model can write one section at a time**, so it never has to hold a 10 000-word file in its head.

### Reading level by level

This is the heart of the system. Instead of pasting a whole base into the context, the AI goes down three levels and stops as soon as it has what it needs:

1. **`knowledge_search`** returns *cards*: the title, the “when to use” sentence, the description and the list of contents of each base that matches. A few hundred tokens.
2. **`knowledge_tree`** returns every entry of one base: id, title, the one-line description. The AI picks the ids it needs.
3. **`knowledge_read`** returns those entries in full. If the text is too long, it comes in **parts of 14 000 characters** (“Part 1/3 · next: part 2”), so a long read never overflows the context.

On a 16 000-token model, this is the difference between “the manual doesn't fit” and “the AI read exactly the three entries that matter”.

### Your bases are yours

Built-in bases (such as the design manual) are read-only. The bases the AI writes for you live in your data folder (`knowledge/<id>.md`). You can read them, fix a mistake by hand, delete them, or ask for an update when the tool changes. Every base keeps its sources and dates, so you can tell how old it is.

## Part 2: your project files

The second system is for *your* documents: course notes, a contract, a code base, a folder of PDFs.

### Turning files into passages

When you add files to a project, Fabro copies them into the project and extracts their text:

- **PDF** with pdf.js, page by page, with a `[page n]` marker so answers can cite the page;
- **Word, Excel, PowerPoint, OpenDocument**: the text of the document, sheets or slides;
- **web pages**: the readable text without menus and scripts;
- **code and text files**: as they are (Fabro refuses binary files it can't read).

The text is then cut into **passages of about 1 200 characters, overlapping by 180**, so a sentence at the edge of a passage is never lost.

### Two ways to search, fused

Each passage is indexed twice:

- **By words**, in SQLite's full-text index (FTS5, BM25 ranking). Always on, instant, and perfect for names, numbers and exact terms.
- **By meaning**, with a small local *embedding* model when one is installed. It finds “salary” when you asked about “pay”.

The two result lists are fused with **Reciprocal Rank Fusion**: each passage gets `1 / (60 + rank)` from each list, and the scores add up. A passage that is good for both comes first, one that is excellent for only one still has a chance. No weights to tune by hand.

### A second opinion: the reranker

If a local *reranker* model is installed, Fabro sends it the question and the best candidates (three times the number of passages needed, at least 12). The reranker reads each pair (question, passage) together, which is slower but much more precise than comparing vectors, and puts them back in order. Fabro then keeps the best ones.

Everything runs on your machine. Without the embedding and reranker models, search by words still works.

## Why two systems?

They answer different needs:

| | Fabro Knowledge | Project files |
|---|---|---|
| What | How to do something (a tool, a method) | What a document says |
| Written by | The AI, once, with your yes | You (your files) |
| Found by | Cards → tree → entries | Words + meaning, fused, reranked |
| Lives in | `knowledge/` | the project folder |

A good answer often uses both: the knowledge base explains how a tool works, and the project files hold your own code or data.

## What we learned

- **One line per entry changes everything.** The level-by-level reading only works if each entry can be judged from one sentence. Most of the work on the format went into that line.
- **Small models need small steps.** Writing a base one section at a time made the difference between failing and succeeding on 4B models.
- **Asking first is better.** Bases created without permission turned into noise. With a yes, and a memory of the noes, they stay useful.

The code is in `src/main/agent/knowledge.js` (Fabro Knowledge) and `src/main/rag.js` (project files). Pull requests are welcome.
