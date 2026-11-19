# CLAUDE.md

Source for https://raumberger.dev, Richard Raumberger's personal blog (software development and astrophotography). It is a static **Jekyll** site (Ruby 3.4.10, kramdown, based on the "Norlin" theme v1.6 by Anvod Studio, see the header of `_includes/main.scss`) deployed to AWS S3.

## Commands

```bash
bundle install                  # gems install into vendor/bundle (see .bundle/config)
bundle exec jekyll serve        # dev server at http://localhost:4000, with live rebuild
bundle exec jekyll build        # production-like build into _site/ (JEKYLL_ENV=production to match CI)
```

There are no tests or linters. Verify changes by building and checking the output in `_site/`.

## Layout

- `_config.yml` – site config: `permalink: pretty`, `jekyll-paginate` (8 posts per page, `/page/:num`), `jekyll-sitemap`, compressed Sass. `_pages` is explicitly included and gets the permalink `/:basename:output_ext`.
- `_data/settings.yml` – the central place for site title and description, nav menu, author, hero text, contact, social links, Disqus id and Mailchimp toggle. Edit this rather than hardcoding in templates.
- `_posts/` – blog posts, named `YYYY-MM-DD-slug.md`.
- `_pages/` – about, contact, contact-thanks, tags. `styleguide.md` at the root is a theme demo page and is excluded from the build.
- `_layouts/` – `default` (base shell), `page`, `post`.
- `_includes/` – partials (head, header, footer, hero, navigation, search, pagination, related and featured posts, footer widgets, cookie consent, Google Analytics, Disqus, JS includes).
- `_sass/` – ITCSS-style SCSS split into `0-settings`, `1-tools`, `2-base`, `3-modules`, `4-layouts`. `_includes/main.scss` is the entry point and imports them.
- `js/` – `common.js` (menu, search overlay and scroll-to-top handlers, about 125 lines) and `scripts.js`. `scripts.js` is a minified bundle of third-party libraries (Lightense image zoom, reframe.js, vanilla-lazyload, Simple Jekyll Search). Don't hand-edit it. Versions are in each section's header comment. Search uses the maintained `sylhare/Simple-Jekyll-Search` fork (the original is archived), which is published on GitHub only, so take `dest/simple-jekyll-search.min.js` from a release tag. `_includes/javascripts.html` loads both files and initialises search.
- `images/` – post images and site artwork. Root-level favicons and `site.webmanifest` are static assets.
- `index.html` (paginated home), `feed.xml` (RSS), `search.json` (client-side search index), `404.html`.

## Writing a post

Create `_posts/YYYY-MM-DD-slug.md` with front matter:

```yaml
---
layout: post
title:  IC1805 - Heart Nebula
description: Short teaser line
date:   2024-01-04 14:00:00 +0100
image:  '/images/20240104_ic1805_1200.webp'   # hero image shown on the post, in listings and as og:image
tags:   [astrophotography]
---
```

- **Astrophotos are never committed at full resolution.** Full-res originals (12-26 MB PNGs) live outside the repo, currently in `../raumberger.dev-originals/`, and visitors get the full image from the post's Astrobin page. For each image, generate two reduced WebPs with libvips and commit only those:
  ```bash
  for w in 1200 2000; do vipsthumbnail IMG.png -s ${w}x${w} -o IMG_$w.webp[Q=82,effort=6,strip]; done
  ```
  `_1200.webp` is for the front-matter `image` (hero, home cards, related posts, og:image). `_2000.webp` is for the in-post gallery.
- Naming: `YYYYMMDD_object[_variant]_<width>.webp`, referenced with absolute paths (`/images/...`).
- Gallery images link to Astrobin instead of zooming. Wrap each one like this, with the post's Astrobin id:
  `<a href="https://www.astrobin.com/ID/" target="_blank" rel="noopener" title="View full resolution on Astrobin"><img src="/images/NAME_2000.webp" alt="..."></a>`.
  `common.js` excludes images inside links from the Lightense zoom, so plain unlinked images still zoom.
- Galleries use raw HTML, e.g. `<div class="gallery-box"><div class="gallery">...</div></div>`. Copy the pattern from an existing astrophotography post.
- Read time is computed in `_layouts/post.html` (about 180 words per minute).
- Tags feed the `/tags/` page (client-filtered with `?tag=`) and related posts (`_includes/related-posts.html`, matched on shared tags).
- Search is client-side. `search.json` renders every post, including a pre-built HTML card, and Simple Jekyll Search filters it. If you change the post card markup in `index.html` or the includes, update `search.json` to match.
- Images in posts and heroes use `class="lazy"` with `data-src` (vanilla-lazyload). Plain `<img src>` also works, as the existing posts show.

## Deployment

`.github/workflows/publish.yml` runs on every push to `main` (and manually). It builds with `JEKYLL_ENV=production`, uploads `_site/`, then syncs it with `aws s3 sync --acl public-read --delete` (after `aws-actions/configure-aws-credentials`) to an S3 bucket in `eu-central-1`. The bucket and credentials come from repo secrets. **Pushing to `main` publishes the site immediately**, so don't push or commit to `main` without being asked.

## Gotchas

- `_site/`, `.jekyll-cache/` and `vendor/` are gitignored. `Gemfile.lock` is listed in `.gitignore` but is tracked anyway, so running `bundle install` modifies it. Don't commit lockfile changes unless asked.
- Gems are unpinned in `Gemfile`, but `Gemfile.lock` is tracked and CI uses it, so run `bundle update` deliberately and check the build.
- `contact.email` in `_data/settings.yml` is not an email address. It is the Formspree form ID (`xyyqawdn`), and `_pages/contact.html` builds `https://formspree.io/f/<id>` from it. Don't replace it with an address.
- Google Analytics is only included if `google-analytics` is set in `settings.yml`, and it currently isn't. Disqus comments appear on posts via `disqus-identifier`. Mailchimp is disabled.
- The theme was upgraded in place (see the git history for past "update to norlin" commits; upstream ships it as a zip with a `_CHANGELOG.md` listing changed files). Prefer small, local edits to theme files, so future theme upgrades stay easy to merge.
- Theme upgrade recipe: upstream v1.6 renamed `_sass/` to `css/` (no underscore prefixes, `{% include_relative %}` instead of `@import`, linked `/css/main.css`). This site deliberately keeps the old layout, with `_sass/` partials imported from `_includes/main.scss` and inlined by `head.html` via `scssify`. When upgrading, copy upstream partials into `_sass/` under their underscore-prefixed names and don't take upstream `head.html`, `_config.yml`, `_data/settings.yml`, `footer.html`, `default.html` (cookie consent), pages, `index.html` or `404.html` wholesale.
- Recent history style: short lowercase commit messages (e.g. "add missing image").
