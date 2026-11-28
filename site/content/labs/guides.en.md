---
date: 2026-11-27
tags: Artifacts, Guides, Quality
summary: Fabro used to give the model a kit of components and templates. Every page looked the same and broke as soon as the content didn't fit. We replaced it with 68 method guides, a picker that costs under 900 tokens, and a checker that looks at the result the way a designer would.
---
# How we rebuilt the guides so Fabro makes better artifacts

An *artifact* is what Fabro makes when you ask for a thing rather than an answer: a web page, a CV, a lab report, a slide deck, a logo. This article explains how the system behind them works today, why we threw away the first one, and what we measured along the way.

## Where we started: a kit

The first versions of Fabro shipped the **Fabro Kit**: a stylesheet full of ready-made components (cards, heroes, tables, timelines), a few themes, and page templates. The model only had to write HTML with the right class names, and Fabro injected the kit when the page was shown.

On paper it was the safe choice for small local models. In practice it had three problems:

1. **Everything looked the same.** A bakery site, a game studio and a school report came out with the same cards, the same spacing and the same accent colour. People noticed after two or three artifacts.
2. **Templates broke on real content.** A template sized for three features broke with seven. A two-column CV broke with a long job title. The model could not fix it, because the layout was not its own.
3. **Small models mixed things up.** They invented class names that looked like kit classes, mixed two themes, or wrote half of the page with the kit and half without.

We kept the kit only for old artifacts (more on that below) and started again from one rule: **teach a method, never a template.**

## A guide is a method, not a design

Each guide is a Markdown file that teaches how to make one kind of piece. It always has the same parts:

- **Decide first**: the questions a designer asks before drawing anything. For a landing page: who arrives, from where, knowing what, and what is the one thing they should do?
- **Build it**: the steps in order, with the structure that usually works and why.
- **Techniques**: the few things that make this kind of piece good (a CV's reading order, a slide's single idea, a poster's distance reading).
- **Mistakes**: what we saw models get wrong, in plain words.
- **Self-check**: what to look at before saying it's done.

What a guide never contains: colour values, font names, pixel sizes, or a block of CSS to copy. Examples explain a decision ("the accent comes from the subject: the clay of a pottery studio"), never a value to reuse. The final question of every guide is the one from [unslop](https://github.com/heydamir/unslop) (Damir Sokolovsky, CC BY 4.0): *would this design fit another product without any change?* If yes, it is not designed yet.

## The library

There are **68 guides for pieces**, in five folders:

| Folder | Guides | Examples |
|---|---|---|
| `web` | 12 | landing page, local business, portfolio, dashboard, docs site, game page |
| `documents` | 33 | CV (classic and sidebar), cover letter, lab report, invoice, menu, study sheet, newsletter, user manual |
| `slides` | 4 | talk deck, pitch deck, lesson deck, data-led deck |
| `svg` | 4 | logo mark, icon, illustration, diagram |
| `technique` | 15 | colour from the subject, system fonts, responsive layout, print CSS, accessibility, SVG charts, dark mode |

On top of that, **19 agent guides** teach work habits rather than design: verifying before saying "done", debugging a failing command, web research, long documents, git basics.

Each file starts with a short header:

```yaml
name: web/landing-page
title: Landing page
when: a one-page website that presents a product… and asks visitors to do one thing
keywords: landing page, page d accueil, site vitrine, startup, mobile app, …
```

Keywords are written in French and English, because people ask in both.

## Picking the right guide without tools

In chat mode the model has no tools: it cannot ask for a guide. So Fabro picks one or two itself, before the model answers, and adds them to the prompt. The picker is deliberately simple and fast (a few milliseconds, no model involved):

1. **What medium?** Regular expressions in French and English recognise web (`site`, `landing`, `appli`…), documents (`pdf`, `A4`, `fiche`, `CV`…), slides (`diapo`, `deck`, `soutenance`…) and drawings (`logo`, `schéma`, `icône`…).
2. **Is it a request to make something?** A verb like *fais*, *crée*, *rédige*, *design*, or a short noun phrase (“a CV for a nurse”) counts. A question (“how do I center a div?”) does not: it gets an answer, not a guide.
3. **Score every guide.** An exact keyword is worth 3 points, a multi-word keyword 4, a close word form 2. A guide of the same medium gets +3, another medium −2, and technique guides −2 so that the guide for the *piece* comes first.
4. **Decide.** Below a threshold, Fabro uses the default guide of the medium (a landing page for “a website”, a formal report for “a PDF”) or nothing at all.

The guide is then fitted into a **budget of about 900 tokens**. It is cut on whole lines, so it never ends mid-sentence. A second guide is added only if it scored at least 60 % of the first one and still fits. Two lines remind the model of the artifact format.

Why so small? Local models often run with 8 000 to 32 000 tokens of context. A guide that takes a third of it leaves no room for the user's content.

## In agent mode: guides as tools

When Fabro works as an agent, the model asks for what it needs:

- `design_guide` returns the full guide for “restaurant website” or “lab report”, the related guides, and the list of **method chapters** (palette, fonts, libraries…) it can read next.
- `find_library` used to return a short list written by hand. It now **searches npm live**, with two phrasings of the need, and returns each candidate with its version, last release date and score, so the model compares at least three before choosing. The hand-written list is still there, but only as a fallback. Versions are always pinned.
- `find_images` finds real photos under free licences, with the credit to show.

## The runtime adds plumbing, never design

When Fabro shows, checks or prints a page, it adds only what a page needs to work: a charset and viewport, `box-sizing`, images that never overflow their box, a default A4 page for documents, 1280×720 pages for slides, the pictures Fabro saved inlined so the file works anywhere, and photo credits at the end if the page doesn't show them.

Every rule has zero specificity or applies only to the viewer. **The page's own CSS always wins.**

## Looking at the result

Guides make good pages more likely. Checking makes broken pages rare. After each artifact, Fabro renders it in a hidden browser at desktop width and at phone width, and runs a script that looks for what a designer would reject:

- the page scrolls sideways at a given width;
- a slide or an A4 sheet has more content than fits;
- text is cut off by its box, or two texts overlap;
- contrast is below 4.5:1 for body text;
- images don't load;
- placeholders are left (*lorem ipsum*, *TODO*, *[your name]*);
- there is no styling at all, or text stays invisible because it waits for a scroll animation;
- a page is empty.

These are **errors**: visibly broken. Other findings are **warnings**: worth a look, not a reason to send the model back.

In chat mode, when there are errors, Fabro sends the model back once or twice with a short message: what is broken, where, and the usual fix. If the model can see images, the screenshot goes with it. The message never suggests a design, only the repair.

## Old artifacts keep working

Thousands of artifacts were made with the kit. Every version saved since v0.2 carries a `plain` flag. Versions without it are recognised by their markup and still get the kit injected, exactly as before. Nobody's old CV changed overnight.

## How we test it

`scripts/guides-test.js` checks every guide's header, the token budgets, the parser, the legacy stamping and the runtime. It also replays **24 real requests in French and English** and checks which guide each one gets. For example, “fiche de révision sur les ondes” must get the study sheet, and “how do I make a div scroll?” must get none.

## What we learned

- **Methods travel, templates don't.** The same guide gives a bakery and a game studio two different sites, because the decisions are made from the subject.
- **Checking matters more than instructions** for small models. A 4B model follows a guide loosely but fixes a precise error message well.
- **Keyword routing has limits.** Unusual requests sometimes get the default guide. The agent mode can ask for another one, the chat mode can't. That's the next thing to improve.

The guides live in `src/main/guides/builtin/`, the picker in `src/main/kit/guide.js` and the checker in `src/main/kit/qa-page.js`. Pull requests are welcome.
