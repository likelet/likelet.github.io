"""Check the generated English preview and its links against the site's source records."""
from html.parser import HTMLParser
from pathlib import Path
import re
import sys
from urllib.parse import unquote, urljoin, urlsplit


class Page(HTMLParser):
    def __init__(self, file):
        super().__init__()
        self.tags = []
        self.text = []
        self.feed(file.read_text(encoding="utf-8"))

    def handle_starttag(self, tag, attrs):
        self.tags.append((tag, dict(attrs)))

    def handle_data(self, text):
        self.text.append(text)

    def values(self, tag, key):
        return [attrs[key] for t, attrs in self.tags if t == tag and key in attrs]


def verify(build):
    base = "/3d-preview/"
    pages = {}
    for file in (build / "3d-preview").rglob("index.html"):
        route = "/" + file.parent.relative_to(build).as_posix() + "/"
        pages[route] = Page(file)
    assert base in pages, "Missing preview homepage"
    study = base + "research/treatment-response/"
    animation = base + "media/cell-interactions.gif"
    poster = base + "media/cell-interactions-poster.png"
    study_anchor = study + "#cell-interactions"
    assert any(attrs.get("id") == "cell-interactions" for _, attrs in pages[study].tags), study
    for route in (base, base + "research/"):
        assert study_anchor in pages[route].values("a", "href"), f"Missing animation link at {route}"
    for route in (base, study):
        page = pages[route]
        posters = [attrs for tag, attrs in page.tags if tag == "img" and attrs.get("src") == poster]
        assert len(posters) == 1 and posters[0].get("alt", "").strip(), f"Missing accessible poster at {route}"
        assert any(tag == "a" and attrs.get("href") == animation and "download" in attrs
                   for tag, attrs in page.tags), f"Missing GIF download at {route}"
    with (build / animation.lstrip("/")).open("rb") as file:
        assert file.read(6) == b"GIF89a", "Expected an animated GIF file"
    with (build / poster.lstrip("/")).open("rb") as file:
        assert file.read(8) == b"\x89PNG\r\n\x1a\n", "Expected a PNG poster"
    assert not pages[base].values("figure", "data-science-model"), "Home should feature the cell animation"
    illustrated = {
        "research/": ["tissue", "ecdna"],
        "research/treatment-response/": ["tissue"],
        "research/extrachromosomal-dna/": ["ecdna"],
    }
    for path, models in illustrated.items():
        page = pages[base + path]
        assert page.values("figure", "data-science-model") == models, path
        assert page.values("button", "data-step") == ["0", "1", "2", "3"] * len(models), base + path
        timelines = [attrs for tag, attrs in page.tags if tag == "input" and attrs.get("type") == "range"]
        assert len(timelines) == len(models), f"Missing timeline at {base + path}"
        for timeline in timelines:
            assert timeline.get("min") == "0" and timeline.get("max") == "3", base + path
        renderers = page.values("script", "data-renderer")
        assert len(renderers) == 1 and (build / renderers[0].lstrip("/")).is_file(), base + path
        preview_images = [src for src in page.values("img", "src") if src.startswith(base + "media/")]
        assert preview_images == ([poster] if base + path == study else []), base + path
        assert not any("data-model-open" in attrs for _, attrs in page.tags), base + path
    content = Path(__file__).resolve().parents[1] / "content"
    lists = [("tool-db", "tools", "index.md"), ("post", "news", "index.md"), ("authors", "people", "_index.md")]
    for source, listing, filename in lists:
        routes = set()
        for record in (content / source).glob("*/" + filename):
            key = record.parent.name.lower().replace(" ", "-")
            route = base + ("about" if source == "authors" and key == "admin" else f"{listing}/{key}") + "/"
            front = re.match(r"^---[ \t]*\n(.*?)\n---(?:\n|$)", record.read_text(encoding="utf-8-sig"), re.S)
            if front and re.search(r"^draft:[ \t]*true[ \t]*(?:#.*)?$", front[1], re.I | re.M):
                assert route not in pages, f"Draft published at {route}"
                continue
            routes.add(route)
        assert routes <= pages.keys(), (listing, routes - pages.keys())
        listing_links = pages[base + listing + "/"].values("a", "href")
        assert routes <= set(listing_links), (listing, routes - set(listing_links))
        if listing == "tools":
            for route in routes:
                assert pages[route].values("img", "src"), f"No tool detail image at {route}"
            assert len(pages[base + listing + "/"].values("img", "src")) == len(routes)
    publication_source = (content / "publications/publications.yaml").read_text(encoding="utf-8")
    expected = len(re.findall(r"^- title:", publication_source, re.M))
    assert len(pages[base + "publications/"].values("article", "id")) == expected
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
            url = urlsplit(urljoin("https://seqworld.com" + route, ref))
            if url.netloc != "seqworld.com" or url.scheme not in ("https", "http"):
                continue
            target = build / unquote(url.path).lstrip("/")
            assert target.exists(), f"{route} links to missing {ref}"
            if url.fragment and url.path in pages:
                ids = {a["id"] for _, a in pages[url.path].tags if "id" in a}
                assert unquote(url.fragment) in ids, f"{route} links to missing anchor {ref}"
    print(f"Verified {len(pages)} English pages and {expected} publications, plus generated links and images.")


if __name__ == "__main__":
    verify(Path(sys.argv[1]))
