"""Check the production Qi Lab pages, media, links and redirects against the source records."""
from html.parser import HTMLParser
from pathlib import Path
import re
import sys
from urllib.parse import unquote, urljoin, urlsplit
from urllib.robotparser import RobotFileParser
import xml.etree.ElementTree as ET


DIRECTIONS = {
    "targeted-therapy-biomarkers": "Biomarker discovery",
    "molecular-subtyping": "Molecular subtyping",
    "tumor-immune-suppression": "Tumor–immune interactions",
    "genomics-software": "Cancer genomics software",
    "gut-microbiome": "The gut microbiome",
}
PRIORITY_SOURCES = {
    "targeted-therapy-biomarkers": {
        "https://pubmed.ncbi.nlm.nih.gov/41237766/", "https://pubmed.ncbi.nlm.nih.gov/27050078/",
        "https://doi.org/10.1001/jamaoncol.2019.2963", "https://doi.org/10.1038/s41392-024-01939-5",
    },
    "molecular-subtyping": {
        "/tools/crossicc/", "https://pubmed.ncbi.nlm.nih.gov/32978617/",
        "https://pubmed.ncbi.nlm.nih.gov/35487942/", "https://pubmed.ncbi.nlm.nih.gov/37059106/",
    },
}
DIRECTION_EXAMPLES = {
    "targeted-therapy-biomarkers": ("POLE", "POLD1"),
    "molecular-subtyping": ("ChangKang", "EGIC"),
}
EXPECTED_LABELS = {
    "targeted-therapy-biomarkers": {"on-treatment tumor", "candidate marker"},
    "molecular-subtyping": {"patient cohorts", "shared subtypes"},
    "tumor-immune-suppression": {"immune cell", "tumor cell"},
}
SCHEMATIC_CLASSES = {"tumor-schematic", "direction-schematic"}
ORIGIN = "https://seqworld.com"
MEDIA = "/3d-preview/media/"


class Page(HTMLParser):
    def __init__(self, file):
        super().__init__()
        self.tags = []
        self.text = []
        self.h1 = []
        self.in_h1 = False
        self.hero_text = []
        self.hero_links = []
        self.in_home_hero = False
        self.directions = []
        self.direction = None
        self.schematic_labels = []
        self.in_schematic = False
        self.label_parts = None
        self.feed(file.read_text(encoding="utf-8"))

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        self.tags.append((tag, attrs))
        if tag == "h1":
            self.in_h1 = True
        if tag == "section" and "home-hero" in attrs.get("class", "").split():
            self.in_home_hero = True
        if self.in_home_hero and tag == "a" and "href" in attrs:
            self.hero_links.append(attrs["href"])
        if tag == "article" and ("data-research-direction" in attrs or "direction-row" in attrs.get("class", "").split()):
            self.direction = {"text": [], "links": set()}
            self.directions.append(self.direction)
        if self.direction is not None and tag == "a" and "href" in attrs:
            self.direction["links"].add(attrs["href"])
        if tag == "svg" and SCHEMATIC_CLASSES.intersection(attrs.get("class", "").split()):
            self.in_schematic = True
            self.schematic_labels.append([])
        elif tag == "text" and self.in_schematic:
            self.label_parts = []

    def handle_endtag(self, tag):
        if tag == "h1":
            self.in_h1 = False
        if tag == "section":
            self.in_home_hero = False
        if tag == "article":
            self.direction = None
        if tag == "text" and self.label_parts is not None:
            self.schematic_labels[-1].append(" ".join("".join(self.label_parts).split()))
            self.label_parts = None
        elif tag == "svg":
            self.in_schematic = False

    def handle_data(self, text):
        self.text.append(text)
        if self.in_h1:
            self.h1.append(text)
        if self.in_home_hero:
            self.hero_text.append(text)
        if self.direction is not None:
            self.direction["text"].append(text.strip())
        if self.label_parts is not None:
            self.label_parts.append(text)

    def values(self, tag, key):
        return [attrs[key] for t, attrs in self.tags if t == tag and key in attrs]

    def canonical(self):
        return [attrs.get("href") for tag, attrs in self.tags
                if tag == "link" and "canonical" in attrs.get("rel", "").lower().split()]

    def noindex(self):
        return any(re.search(r"\b(noindex|none)\b", attrs.get("content", ""), re.I)
                   for tag, attrs in self.tags if tag == "meta" and attrs.get("name", "").lower() == "robots")


def source_records(directory, filename):
    for record in directory.glob("*/" + filename):
        key = record.parent.name.lower().replace(" ", "-")
        front = re.match(r"^---[ \t]*\n(.*?)\n---(?:\n|$)", record.read_text(encoding="utf-8-sig"), re.S)
        fields = front[1] if front else ""
        draft = re.search(r"^draft:[ \t]*true[ \t]*(?:#.*)?$", fields, re.I | re.M)
        slug = re.search(r"^slug:[ \t]*['\"]?([\w-]+)['\"]?[ \t]*$", fields, re.M)
        yield key, slug[1] if slug else key, bool(draft)


def check_redirect(build, alias, destination):
    file = build / alias.lstrip("/") / "index.html"
    assert file.is_file(), f"Missing redirect {alias}"
    page = Page(file)
    expected = ORIGIN + destination
    assert page.canonical() == [expected] and page.noindex(), f"Incorrect redirect metadata at {alias}"
    refresh = [attrs.get("content", "") for tag, attrs in page.tags if tag == "meta"
               and attrs.get("http-equiv", "").lower() == "refresh"]
    match = re.fullmatch(r"0\s*;\s*url\s*=\s*(.+)", refresh[0], re.I) if len(refresh) == 1 else None
    assert match and urljoin(ORIGIN + alias, match[1].strip("'\" ")) == expected, f"Wrong redirect target at {alias}"
    assert expected in [urljoin(ORIGIN + alias, ref) for ref in page.values("a", "href")], f"Missing fallback link at {alias}"
    code = " ".join(page.text)
    assert all(word in code for word in ("replace", "search", "hash")), f"Missing query/fragment forwarding at {alias}"


def check_diagram_assets(directory, name):
    ns = "{http://www.w3.org/2000/svg}"
    svg = ET.parse(directory / (name + ".svg")).getroot()
    assert svg.tag == ns + "svg" and svg.get("role") == "img", name
    description = (svg.findtext(ns + "desc") or "").strip()
    assert (svg.findtext(ns + "title") or "").strip() and description, f"Missing SVG title or description: {name}"
    labels = [" ".join("".join(node.itertext()).split()) for node in svg.iter(ns + "text")]
    assert len(labels) == 2 and all(labels) and labels[0] != labels[1], f"Expected two visible labels: {name}, {labels}"
    if name in EXPECTED_LABELS:
        assert set(labels) == EXPECTED_LABELS[name], (name, labels)
    if name == "tumor-immune-suppression":
        assert all(term in description.lower() for term in (*labels, "local immune suppression")), description
    css = " ".join(node.text or "" for node in svg.iter(ns + "style"))
    assert all(token in css for token in ("@keyframes", "infinite", "prefers-reduced-motion")), name
    gif = (directory / (name + ".gif")).read_bytes()
    assert gif.startswith(b"GIF89a") and b"NETSCAPE2.0\x03\x01\x00\x00\x00" in gif, f"Expected a looping GIF: {name}"
    return labels


def verify(build):
    content = Path(__file__).resolve().parents[1] / "content"
    canonical_routes = {"/", "/about/", "/research/", "/research/treatment-response/",
                        "/research/extrachromosomal-dna/", "/publications/", "/contact/"}
    collections = {}
    aliases = {"/tool-db/": "/tools/", "/post/": "/news/"}
    for source, listing, filename in (("tool-db", "tools", "index.md"), ("post", "news", "index.md"),
                                      ("authors", "people", "_index.md")):
        routes = set()
        for key, slug, draft in source_records(content / source, filename):
            route = "/about/" if source == "authors" and key == "admin" else f"/{listing}/{key}/"
            if draft:
                assert not (build / route.lstrip("/") / "index.html").exists(), f"Draft published at {route}"
                continue
            routes.add(route)
            legacy = "author" if source == "authors" else source
            aliases[f"/{legacy}/{slug}/"] = route
        collections[listing] = routes
        canonical_routes.update(routes)
        canonical_routes.add(f"/{listing}/")
    pages = {}
    for route in sorted(canonical_routes):
        file = build / route.lstrip("/") / "index.html"
        assert file.is_file(), f"Missing production page at {route}"
        pages[route] = Page(file)
        aliases["/3d-preview" + route] = route
    sitemap = ET.parse(build / "sitemap.xml")
    locations = [node.text for node in sitemap.iter("{http://www.sitemaps.org/schemas/sitemap/0.9}loc")]
    assert sorted(locations) == sorted(ORIGIN + route for route in canonical_routes), "Sitemap differs from canonical routes"
    robots = RobotFileParser()
    robots.parse((build / "robots.txt").read_text(encoding="utf-8").splitlines())
    for route, page in pages.items():
        assert page.canonical() == [ORIGIN + route], f"Wrong canonical URL at {route}: {page.canonical()}"
        assert not page.noindex() and robots.can_fetch("*", ORIGIN + route), f"Indexing blocked at {route}"
    for alias, destination in aliases.items():
        check_redirect(build, alias, destination)
    study = "/research/treatment-response/"
    study_anchor = study + "#cell-interactions"
    for route in ("/", "/research/"):
        page = pages[route]
        assert study_anchor in page.values("a", "href"), f"Missing diagram link at {route}"
        assert len(page.directions) == len(DIRECTIONS), f"Expected five research directions at {route}"
        for (name, field), row in zip(DIRECTIONS.items(), page.directions):
            assert field in row["text"], f"Expected {field} at {route}"
            assert not {"Machine learning", "Targeted therapy"}.intersection(row["text"]), f"Obsolete direction at {route}"
            required = PRIORITY_SOURCES.get(name, set())
            assert required <= row["links"], (route, field, required - row["links"])
            for example in DIRECTION_EXAMPLES.get(name, ()):
                assert re.search(rf"\b{example}\b", " ".join(row["text"])), f"Missing {example} under {field} at {route}"
    home = pages["/"]
    home_title = "".join(home.h1).strip()
    assert home_title == "Qi Lab", f"Expected homepage H1 'Qi Lab', found {home_title!r}"
    introduction = " ".join(home.hero_text)
    assert "Sun Yat-sen University Cancer Center" in introduction, "Missing lab affiliation in the homepage introduction"
    assert "/people/" in home.hero_links, "Missing team link in the homepage introduction"
    assert not re.search(r"\b(I|my|me)\b", introduction, re.I), "The homepage introduction should speak for the lab"
    assert "".join(pages["/about/"].h1).strip() == "Qi Zhao", "Expected the Qi Zhao profile at /about/"
    assert home.values("section", "id").count("research-directions") == 1, "Missing research directions section"
    assert home.values("article", "data-research-direction") == list(DIRECTIONS), "Expected five directions in priority order"
    media = build / MEDIA.lstrip("/")
    labels = {name: check_diagram_assets(media, name) for name in DIRECTIONS}
    for route, anchor, names in (("/", "tissue-figure", DIRECTIONS), (study, "cell-interactions", ("tumor-immune-suppression",))):
        page = pages[route]
        ids = [attrs["id"] for _, attrs in page.tags if "id" in attrs]
        assert anchor in ids and len(ids) == len(set(ids)), f"Missing #{anchor} or duplicate IDs at {route}"
        drawings = [attrs for tag, attrs in page.tags if tag == "svg"
                    and SCHEMATIC_CLASSES.intersection(attrs.get("class", "").split())]
        assert len(drawings) == len(names) and all(svg.get("role") == "img" for svg in drawings), route
        assert page.schematic_labels == [labels[name] for name in names], f"Inline/download labels differ at {route}"
        controls = [attrs for tag, attrs in page.tags if tag == "button" and "data-motion-toggle" in attrs]
        if route == "/":
            assert not controls, "The homepage diagrams should not show playback controls"
            links = [urlsplit(href).path for card in home.directions for href in card["links"]]
            assert not any(path.endswith((".svg", ".gif")) for path in links), "The homepage diagrams should not offer downloads"
            continue
        assert len(controls) == len(names), f"Expected one playback control per diagram at {route}"
        downloads = [urlsplit(attrs["href"]).path for tag, attrs in page.tags if tag == "a" and "download" in attrs]
        for name in names:
            for extension in ("svg", "gif"):
                asset = f"{MEDIA}{name}.{extension}"
                assert downloads.count(asset) == 1, f"Missing or duplicate download for {asset} at {route}"
    assert not home.values("figure", "data-science-model"), "Home should feature the direction diagrams"
    illustrated = {
        "/research/": ["tissue", "ecdna"],
        "/research/treatment-response/": ["tissue"],
        "/research/extrachromosomal-dna/": ["ecdna"],
    }
    for path, models in illustrated.items():
        page = pages[path]
        assert page.values("figure", "data-science-model") == models, path
        assert page.values("button", "data-step") == ["0", "1", "2", "3"] * len(models), path
        timelines = [attrs for tag, attrs in page.tags if tag == "input" and attrs.get("type") == "range"]
        assert len(timelines) == len(models), f"Missing timeline at {path}"
        for timeline in timelines:
            assert timeline.get("min") == "0" and timeline.get("max") == "3", path
        renderers = page.values("script", "data-renderer")
        assert len(renderers) == 1 and (build / renderers[0].lstrip("/")).is_file(), path
        preview_images = [src for src in page.values("img", "src") if src.startswith(MEDIA)]
        assert not preview_images, f"Unexpected external preview image at {path}"
        assert not any("data-model-open" in attrs for _, attrs in page.tags), path
    for listing, routes in collections.items():
        listing_page = pages[f"/{listing}/"]
        listing_links = listing_page.values("a", "href")
        assert routes <= set(listing_links), (listing, routes - set(listing_links))
        if listing == "tools":
            for route in routes:
                assert pages[route].values("img", "src"), f"No tool detail image at {route}"
            assert len(listing_page.values("img", "src")) == len(routes)
    publication_source = (content / "publications/publications.yaml").read_text(encoding="utf-8")
    expected = len(re.findall(r"^- title:", publication_source, re.M))
    assert len(pages["/publications/"].values("article", "id")) == expected
    for route, page in pages.items():
        assert page.values("html", "lang") == ["en"], route
        assert sum(tag == "h1" for tag, _ in page.tags) == 1, f"Missing or duplicate H1 at {route}"
        assert not re.search(r"[\u3400-\u9fff]", "".join(page.text)), f"Untranslated text at {route}"
        for tag, attrs in page.tags:
            if tag == "img":
                assert "alt" in attrs, f"Missing alternative text at {route}"
            ref = attrs.get("src") if tag in ("img", "script") else attrs.get("href") if tag in ("a", "link") else None
            if not ref:
                continue
            url = urlsplit(urljoin(ORIGIN + route, ref))
            if url.netloc != "seqworld.com" or url.scheme not in ("https", "http"):
                continue
            target = build / unquote(url.path).lstrip("/")
            assert target.exists(), f"{route} links to missing {ref}"
            if tag == "a":
                assert url.path.rstrip("/") + "/" not in aliases, f"{route} still links through legacy URL {ref}"
            if url.fragment and url.path in pages:
                ids = {a["id"] for _, a in pages[url.path].tags if "id" in a}
                assert unquote(url.fragment) in ids, f"{route} links to missing anchor {ref}"
    print(f"Verified {len(pages)} canonical English pages, {len(aliases)} redirects and {expected} publications, plus links and media.")


if __name__ == "__main__":
    verify(Path(sys.argv[1]))
