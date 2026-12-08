#!/usr/bin/env python3
"""Zoadra Docuwriter exporter (standard library only).

Turns a writing-studio document (HTML from the editor plus settings) into
ODT, DOCX, RTF, PDF, Markdown or plain text.

    python docexport.py --format docx --in doc.json --out "My Story.docx"

doc.json: {"title": "...", "author": "...", "html": "<p>...</p>",
           "settings": {"pageSize": "letter|a4", "font": "serif|sans", "fontSize": 12,
                        "lineSpacing": 1.5, "titlePage": true, "pageNumbers": true}}
Prints {"ok": true, "file": "...", "message": "..."} as JSON.
"""
from __future__ import annotations

import argparse
import datetime as _dt
import html
import io
import json
import re
import sys
import unicodedata
import zipfile
import zlib
from html.parser import HTMLParser

HERE = __file__
try:
    from fontwidths import WIDTHS
except ImportError:  # run from another folder
    import os
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from fontwidths import WIDTHS

# --------------------------------------------------------------------------------------
# HTML -> blocks
# --------------------------------------------------------------------------------------

BLOCK_TAGS = {"p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "blockquote", "pre", "td", "th"}


class Run(dict):
    """A piece of text with styles: text, b, i, u, s, code, sup, sub, link (wiki title)."""


class Block(dict):
    pass


class _Parser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.blocks: list[Block] = []
        self.style = [{}]
        self.cur: Block | None = None
        self.lists: list[dict] = []  # stack of {"ordered": bool, "n": int}
        self.quote = 0
        self.pre = 0
        self.table = None  # {"rows": [[cell_runs]]}
        self.row = None
        self.cell = None
        self.align_stack = [None]

    # -- helpers
    def _flush(self):
        if self.cur is not None:
            runs = self.cur["runs"]
            # trim whitespace at the edges of the paragraph
            if runs and not self.pre:
                runs[0]["text"] = runs[0]["text"].lstrip()
                runs[-1]["text"] = runs[-1]["text"].rstrip()
            self.cur["runs"] = [r for r in runs if r["text"]]
            if self.cell is not None:
                if self.cell and self.cur["runs"]:
                    self.cell.append(Run(text=" "))
                self.cell.extend(self.cur["runs"])
            elif self.cur["runs"] or self.cur["type"] in ("li",):
                self.blocks.append(self.cur)
            self.cur = None

    def _start(self, kind, align=None, indent=False):
        self._flush()
        b = Block(type=kind, runs=[], align=align, quote=self.quote, indent=bool(indent))
        if kind == "li" and self.lists:
            lst = self.lists[-1]
            lst["n"] += 1
            b.update(level=len(self.lists), ordered=lst["ordered"], number=lst["n"])
        self.cur = b

    @staticmethod
    def _align(attrs):
        st = attrs.get("style", "") or ""
        m = re.search(r"text-align:\s*(left|center|right|justify)", st)
        return m.group(1) if m else None

    def handle_starttag(self, tag, attrs_list):
        attrs = dict(attrs_list)
        st = dict(self.style[-1])
        if tag in ("strong", "b"):
            st["b"] = True
        elif tag in ("em", "i"):
            st["i"] = True
        elif tag == "u":
            st["u"] = True
        elif tag in ("s", "del", "strike"):
            st["s"] = True
        elif tag == "code":
            st["code"] = True
        elif tag == "sup":
            st["sup"] = True
        elif tag == "sub":
            st["sub"] = True
        elif tag == "a":
            if attrs.get("data-wiki-title"):
                st["link"] = attrs["data-wiki-title"]
            elif attrs.get("href"):
                st["href"] = attrs["href"]
        if tag in ("strong", "b", "em", "i", "u", "s", "del", "strike", "code", "sup", "sub", "a", "span", "mark", "font"):
            self.style.append(st)
            return
        if tag in ("ul", "ol"):
            self._flush()
            self.lists.append({"ordered": tag == "ol", "n": int(attrs.get("start") or 1) - 1})
        elif tag == "li":
            self._start("li")
        elif tag == "blockquote":
            self._flush()
            self.quote += 1
        elif tag == "pre":
            self._start("code")
            self.pre += 1
        elif tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            self._start("h" + str(min(int(tag[1]), 3)), self._align(attrs))
        elif tag == "p":
            is_ind = ("data-indent" in attrs and attrs.get("data-indent") != "false")
            # a <p> directly inside <li> continues the list item
            if self.cur is not None and self.cur["type"] == "li" and not self.cur["runs"]:
                self.cur["align"] = self._align(attrs)
            elif self.cur is not None and self.cur["type"] == "li":
                self._flush()
                self._start("p", self._align(attrs), indent=is_ind)
                self.cur["level"] = len(self.lists)
                self.cur["cont"] = True
            else:
                self._start("p", self._align(attrs), indent=is_ind)
        elif tag == "hr":
            self._flush()
            self.blocks.append(Block(type="hr", runs=[]))
        elif tag == "div" and ("data-page-break" in attrs or "page-break" in (attrs.get("class") or "")):
            self._flush()
            self.blocks.append(Block(type="pagebreak", runs=[]))
        elif tag == "br":
            if self.cur is None:
                self._start("p")
            self.cur["runs"].append(Run(text="\n", **self.style[-1]))
        elif tag == "img":
            self._flush()
            self.blocks.append(Block(type="image", runs=[Run(text=attrs.get("alt") or "image")], src=attrs.get("src", "")))
        elif tag == "table":
            self._flush()
            self.table = {"rows": []}
        elif tag == "tr" and self.table is not None:
            self.row = []
            self.table["rows"].append(self.row)
        elif tag in ("td", "th") and self.row is not None:
            self.cell = []
            self.row.append({"runs": self.cell, "header": tag == "th"})

    def handle_endtag(self, tag):
        if tag in ("strong", "b", "em", "i", "u", "s", "del", "strike", "code", "sup", "sub", "a", "span", "mark", "font"):
            if len(self.style) > 1:
                self.style.pop()
            return
        if tag in ("p", "h1", "h2", "h3", "h4", "h5", "h6", "li"):
            self._flush()
        elif tag in ("ul", "ol"):
            self._flush()
            if self.lists:
                self.lists.pop()
        elif tag == "blockquote":
            self._flush()
            self.quote = max(0, self.quote - 1)
        elif tag == "pre":
            self._flush()
            self.pre = max(0, self.pre - 1)
        elif tag in ("td", "th"):
            self._flush()
            self.cell = None
        elif tag == "tr":
            self.row = None
        elif tag == "table":
            self._flush()
            if self.table and self.table["rows"]:
                self.blocks.append(Block(type="table", runs=[], rows=self.table["rows"]))
            self.table = None

    def handle_data(self, data):
        if not data:
            return
        if not self.pre:
            data = re.sub(r"\s+", " ", data)
            if data == " " and self.cur is None:
                return
        if self.cur is None:
            if self.cell is not None:
                self._start("p")
            elif not data.strip():
                return
            else:
                self._start("p")
        st = self.style[-1]
        self.cur["runs"].append(Run(text=data, **st))


def parse_html(src: str) -> list[Block]:
    p = _Parser()
    p.feed(src or "")
    p.close()
    p._flush()
    # merge adjacent runs with identical style
    for b in p.blocks:
        merged = []
        for r in b.get("runs", []):
            if merged and {k: v for k, v in merged[-1].items() if k != "text"} == {k: v for k, v in r.items() if k != "text"}:
                merged[-1]["text"] += r["text"]
            else:
                merged.append(Run(r))
        b["runs"] = merged
    return p.blocks


def plain(runs) -> str:
    return "".join(r["text"] for r in runs)


# --------------------------------------------------------------------------------------
# Plain text and Markdown
# --------------------------------------------------------------------------------------

def list_marker(b):
    return f"{b.get('number', 1)}." if b.get("ordered") else "-"


def to_txt(doc, blocks):
    out = []
    if doc.get("titlePage") or doc.get("title"):
        out += [doc.get("title", ""), *( [f"by {doc['author']}"] if doc.get("author") else []), "", ""]
    for b in blocks:
        t = b["type"]
        text = plain(b["runs"])
        q = "    " * b.get("quote", 0)
        if t in ("h1", "h2", "h3"):
            out += [text.upper() if t == "h1" else text, ("=" if t == "h1" else "-") * len(text), ""]
        elif t == "li":
            ind = "  " * (b.get("level", 1) - 1)
            out.append(f"{q}{ind}{'•' if not b.get('ordered') else str(b.get('number')) + '.'} {text}")
        elif t == "hr":
            out += ["", "* * *", ""]
        elif t == "pagebreak":
            out += ["", "\f"]
        elif t == "table":
            for row in b["rows"]:
                out.append(" | ".join(plain(c["runs"]) for c in row))
            out.append("")
        elif t == "image":
            out += [f"[Image: {text}]", ""]
        else:
            lead_ind = "    " if (b.get("indent") and not b.get("quote")) else ""
            out += [q + lead_ind + text.replace("\n", "\n" + q), ""]
    return "\n".join(out).rstrip() + "\n"


def md_runs(runs, wikilinks=True):
    s = []
    for r in runs:
        t = r["text"]
        if not t:
            continue
        if r.get("code"):
            s.append(f"`{t}`")
            continue
        lead = len(t) - len(t.lstrip())
        trail = len(t) - len(t.rstrip())
        core = t.strip()
        if not core:
            s.append(t)
            continue
        core = re.sub(r"([*_`\[\]])", r"\\\1", core) if not r.get("link") else core
        if r.get("link"):
            title = r["link"]
            core = f"[[{title}]]" if (wikilinks and title.strip().lower() == core.strip().lower()) else (f"[[{title}|{core}]]" if wikilinks else core)
        elif r.get("href"):
            core = f"[{core}]({r['href']})"
        if r.get("b") and r.get("i"):
            core = f"***{core}***"
        elif r.get("b"):
            core = f"**{core}**"
        elif r.get("i"):
            core = f"*{core}*"
        if r.get("s"):
            core = f"~~{core}~~"
        if r.get("u"):
            core = f"<u>{core}</u>"
        if r.get("sup"):
            core = f"<sup>{core}</sup>"
        if r.get("sub"):
            core = f"<sub>{core}</sub>"
        s.append(" " * lead + core + " " * trail)
    return "".join(s).replace("\n", "  \n")


def to_md(doc, blocks, wikilinks=True, with_title=True):
    out = []
    if with_title and doc.get("title"):
        out += [f"# {doc['title']}", ""]
        if doc.get("author"):
            out += [f"*by {doc['author']}*", ""]
    prev = None
    prev_li = None
    for b in blocks:
        t = b["type"]
        q = "> " * b.get("quote", 0)
        text = md_runs(b["runs"], wikilinks)
        if prev == "li" and t != "li":
            out.append("")
        if t in ("h1", "h2", "h3"):
            lvl = int(t[1]) + (1 if with_title else 0)
            out += [q + "#" * min(lvl, 6) + " " + text, ""]
        elif t == "li":
            ind = "   " * (b.get("level", 1) - 1)
            if prev_li is not None and b.get("level", 1) == 1 and prev_li.get("level", 1) == 1 and bool(prev_li.get("ordered")) != bool(b.get("ordered")):
                out.append("")
            out.append(f"{q}{ind}{list_marker(b)} {text}")
        elif t == "hr":
            out += ["---", ""]
        elif t == "pagebreak":
            out += ["<div style=\"page-break-after: always\"></div>", ""]
        elif t == "code":
            out += ["```", plain(b["runs"]), "```", ""]
        elif t == "table":
            rows = b["rows"]
            width = max(len(r) for r in rows)
            for i, row in enumerate(rows):
                cells = [md_runs(c["runs"], wikilinks).replace("|", "\\|") for c in row] + [""] * (width - len(row))
                out.append("| " + " | ".join(cells) + " |")
                if i == 0:
                    out.append("|" + "---|" * width)
            out.append("")
        elif t == "image":
            out += [f"![{plain(b['runs'])}]({b.get('src', '')})", ""]
        else:
            out += [q + text, ""] if text.strip() else []
        prev = t
        prev_li = b if t == "li" else (prev_li if t == "li" else None)
    return "\n".join(out).rstrip() + "\n"


# --------------------------------------------------------------------------------------
# RTF
# --------------------------------------------------------------------------------------

def rtf_escape(t: str) -> str:
    out = []
    for ch in t:
        o = ord(ch)
        if ch in "\\{}":
            out.append("\\" + ch)
        elif ch == "\n":
            out.append("\\line ")
        elif ch == "\t":
            out.append("\\tab ")
        elif o < 128:
            out.append(ch)
        else:
            data = ch.encode("utf-16-le")
            for i in range(0, len(data), 2):
                u = int.from_bytes(data[i:i + 2], "little")
                out.append("\\u%d?" % (u if u < 32768 else u - 65536))
    return "".join(out)


def rtf_runs(runs, base_size):
    s = []
    for r in runs:
        f = ""
        if r.get("b"):
            f += "\\b"
        if r.get("i"):
            f += "\\i"
        if r.get("u"):
            f += "\\ul"
        if r.get("s"):
            f += "\\strike"
        if r.get("sup"):
            f += "\\super"
        if r.get("sub"):
            f += "\\sub"
        if r.get("code"):
            f += "\\f2"
        s.append("{" + f + (" " if f else "") + rtf_escape(r["text"]) + "}")
    return "".join(s)


def to_rtf(doc, blocks, st):
    size = int(st["fontSize"] * 2)
    body_font = 0 if st["font"] == "serif" else 1
    ls = int(240 * st["lineSpacing"])
    out = ["{\\rtf1\\ansi\\ansicpg1252\\deff0",
           "{\\fonttbl{\\f0\\froman Times New Roman;}{\\f1\\fswiss Helvetica;}{\\f2\\fmodern Courier New;}}",
           "{\\info{\\title " + rtf_escape(doc.get("title", "")) + "}{\\author " + rtf_escape(doc.get("author", "")) + "}}",
           ("\\paperw11906\\paperh16838" if st["pageSize"] == "a4" else "\\paperw12240\\paperh15840") + "\\margl1440\\margr1440\\margt1440\\margb1440",
           f"\\f{body_font}\\fs{size}"]
    if st.get("pageNumbers"):
        out.append("{\\footer\\pard\\qc{\\field{\\*\\fldinst PAGE}{\\fldrslt 1}}\\par}")
    if st.get("titlePage"):
        out.append(f"\\pard\\qc\\sb4000\\sa400{{\\b\\fs{size * 2} {rtf_escape(doc.get('title', ''))}}}\\par")
        if doc.get("author"):
            out.append(f"\\pard\\qc{{\\fs{int(size * 1.2)} {rtf_escape(doc['author'])}}}\\par")
        out.append("\\page")
    aligns = {"center": "\\qc", "right": "\\qr", "justify": "\\qj"}
    for b in blocks:
        t = b["type"]
        q = b.get("quote", 0) * 720
        al = aligns.get(b.get("align") or "", "\\ql")
        if t in ("h1", "h2", "h3"):
            hs = {"h1": 2.0, "h2": 1.5, "h3": 1.2}[t]
            out.append(f"\\pard{al}\\sb360\\sa180\\keepn{{\\b\\fs{int(size * hs)} {rtf_runs(b['runs'], size)}}}\\par")
        elif t == "li":
            lvl = b.get("level", 1)
            marker = f"{b.get('number')}." if b.get("ordered") else "\\bullet"
            out.append(f"\\pard{al}\\sl{ls}\\slmult1\\li{360 * lvl + 360 + q}\\fi-360\\sa60 {marker}\\tab {rtf_runs(b['runs'], size)}\\par")
        elif t == "hr":
            out.append("\\pard\\qc\\sb240\\sa240 * * *\\par")
        elif t == "pagebreak":
            out.append("\\page")
        elif t == "table":
            for row in b["rows"]:
                n = max(1, len(row))
                w = 9000 // n
                cells = "".join(f"\\clbrdrt\\brdrs\\clbrdrl\\brdrs\\clbrdrb\\brdrs\\clbrdrr\\brdrs\\cellx{w * (i + 1)}" for i in range(n))
                out.append("\\trowd\\trgaph108" + cells)
                out.append("".join("\\pard\\intbl " + ("{\\b " if c["header"] else "{") + rtf_runs(c["runs"], size) + "}\\cell" for c in row) + "\\row")
            out.append("\\pard\\par")
        elif t == "code":
            out.append(f"\\pard\\sa120{{\\f2 {rtf_escape(plain(b['runs']))}}}\\par")
        elif t == "image":
            out.append(f"\\pard\\qc{{\\i [Image: {rtf_escape(plain(b['runs']))}]}}\\par")
        else:
            fi = "\\fi720" if (b.get("indent") and not q) else ""
            out.append(f"\\pard{al}\\sl{ls}\\slmult1\\li{q}\\ri{q}{fi}\\sa{int(st['fontSize'] * 10)} {rtf_runs(b['runs'], size)}\\par")
    out.append("}")
    return "\n".join(out)


# --------------------------------------------------------------------------------------
# DOCX (Office Open XML)
# --------------------------------------------------------------------------------------

def x(t: str) -> str:
    return html.escape(t, quote=True)


def docx_runs(runs, base_font):
    out = []
    for r in runs:
        props = []
        if r.get("code"):
            props.append('<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>')
        if r.get("b"):
            props.append("<w:b/>")
        if r.get("i"):
            props.append("<w:i/>")
        if r.get("s"):
            props.append("<w:strike/>")
        if r.get("u"):
            props.append('<w:u w:val="single"/>')
        if r.get("sup"):
            props.append('<w:vertAlign w:val="superscript"/>')
        if r.get("sub"):
            props.append('<w:vertAlign w:val="subscript"/>')
        rpr = f"<w:rPr>{''.join(props)}</w:rPr>" if props else ""
        parts = r["text"].split("\n")
        for i, part in enumerate(parts):
            if i:
                out.append(f"<w:r>{rpr}<w:br/></w:r>")
            if part:
                out.append(f'<w:r>{rpr}<w:t xml:space="preserve">{x(part)}</w:t></w:r>')
    return "".join(out)


def docx_para(runs_xml, style=None, align=None, ind=None, extra=""):
    ppr = []
    if style:
        ppr.append(f'<w:pStyle w:val="{style}"/>')
    ppr.append(extra)
    if ind:
        ppr.append(ind)
    if align:
        ppr.append(f'<w:jc w:val="{ {"justify": "both"}.get(align, align) }"/>')
    return f"<w:p><w:pPr>{''.join(ppr)}</w:pPr>{runs_xml}</w:p>"


def to_docx(doc, blocks, st, path):
    font = "Times New Roman" if st["font"] == "serif" else "Helvetica"
    sz = int(st["fontSize"] * 2)
    line = int(240 * st["lineSpacing"])
    body = []
    if st.get("titlePage"):
        body.append(docx_para(f'<w:r><w:t>{x(doc.get("title", ""))}</w:t></w:r>', "Title", "center", extra='<w:spacing w:before="4000"/>'))
        if doc.get("author"):
            body.append(docx_para(f'<w:r><w:t>{x(doc["author"])}</w:t></w:r>', "Subtitle", "center"))
        body.append('<w:p><w:r><w:br w:type="page"/></w:r></w:p>')
    for b in blocks:
        t = b["type"]
        q = b.get("quote", 0)
        if t in ("h1", "h2", "h3"):
            body.append(docx_para(docx_runs(b["runs"], font), "Heading" + t[1], b.get("align")))
        elif t == "li":
            lvl = b.get("level", 1)
            marker = f"{b.get('number')}." if b.get("ordered") else "•"
            ind = f'<w:ind w:left="{360 * lvl + 360 + q * 720}" w:hanging="360"/>'
            body.append(docx_para(f'<w:r><w:t xml:space="preserve">{marker}</w:t></w:r><w:r><w:tab/></w:r>' + docx_runs(b["runs"], font),
                                  "ListParagraph", b.get("align"), ind, '<w:tabs><w:tab w:val="left" w:pos="%d"/></w:tabs>' % (360 * lvl + 360 + q * 720)))
        elif t == "hr":
            body.append(docx_para('<w:r><w:t>* * *</w:t></w:r>', None, "center"))
        elif t == "pagebreak":
            body.append('<w:p><w:r><w:br w:type="page"/></w:r></w:p>')
        elif t == "code":
            body.append(docx_para(docx_runs([Run(b["runs"][0], code=True)] if b["runs"] else [], font), "Code"))
        elif t == "image":
            body.append(docx_para(f'<w:r><w:rPr><w:i/></w:rPr><w:t>[Image: {x(plain(b["runs"]))}]</w:t></w:r>', None, "center"))
        elif t == "table":
            rows_xml = []
            width = max(len(r) for r in b["rows"])
            for row in b["rows"]:
                cells = []
                for c in row + [{"runs": [], "header": False}] * (width - len(row)):
                    runs = [Run(r, b=True) for r in c["runs"]] if c["header"] else c["runs"]
                    cells.append(f'<w:tc><w:tcPr><w:tcW w:w="{9000 // width}" w:type="dxa"/></w:tcPr>{docx_para(docx_runs(runs, font))}</w:tc>')
                rows_xml.append("<w:tr>" + "".join(cells) + "</w:tr>")
            grid = ('<w:gridCol w:w="%d"/>' % (9000 // width)) * width
            borders = "".join(f'<w:{s} w:val="single" w:sz="4" w:space="0" w:color="888888"/>' for s in ("top", "left", "bottom", "right", "insideH", "insideV"))
            body.append(f'<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>{borders}</w:tblBorders></w:tblPr>'
                        f'<w:tblGrid>{grid}</w:tblGrid>{"".join(rows_xml)}</w:tbl>')
            body.append("<w:p/>")
        else:
            if q:
                ind = f'<w:ind w:left="{q * 720}" w:right="{q * 720}"/>'
            elif b.get("indent"):
                ind = '<w:ind w:firstLine="720"/>'
            else:
                ind = None
            body.append(docx_para(docx_runs(b["runs"], font), "Quote" if q else None, b.get("align"), ind))
    w, h = (11906, 16838) if st["pageSize"] == "a4" else (12240, 15840)
    footer_ref = '<w:footerReference w:type="default" r:id="rIdFooter"/>' if st.get("pageNumbers") else ""
    sect = (f'<w:sectPr>{footer_ref}<w:pgSz w:w="{w}" w:h="{h}"/>'
            '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>')
    ns = ('xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
          'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"')
    document = f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document {ns}><w:body>{"".join(body)}{sect}</w:body></w:document>'

    def style(sid, name, rpr, ppr="", based="Normal"):
        return (f'<w:style w:type="paragraph" w:styleId="{sid}"><w:name w:val="{name}"/><w:basedOn w:val="{based}"/>'
                f'<w:next w:val="Normal"/><w:qFormat/><w:pPr>{ppr}</w:pPr><w:rPr>{rpr}</w:rPr></w:style>')
    styles = (f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles {ns}>'
              f'<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="{font}" w:hAnsi="{font}" w:cs="{font}" w:eastAsia="{font}"/>'
              f'<w:sz w:val="{sz}"/><w:szCs w:val="{sz}"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault>'
              f'<w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="{line}" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
              '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
              + style("Title", "Title", f'<w:b/><w:sz w:val="{sz * 2 + 8}"/>', '<w:jc w:val="center"/><w:spacing w:after="400"/>')
              + style("Subtitle", "Subtitle", f'<w:i/><w:sz w:val="{int(sz * 1.3)}"/>', '<w:jc w:val="center"/>')
              + style("Heading1", "heading 1", f'<w:b/><w:sz w:val="{sz * 2}"/>', '<w:keepNext/><w:spacing w:before="480" w:after="240"/><w:outlineLvl w:val="0"/>')
              + style("Heading2", "heading 2", f'<w:b/><w:sz w:val="{int(sz * 1.5)}"/>', '<w:keepNext/><w:spacing w:before="360" w:after="160"/><w:outlineLvl w:val="1"/>')
              + style("Heading3", "heading 3", f'<w:b/><w:i/><w:sz w:val="{int(sz * 1.2)}"/>', '<w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="2"/>')
              + style("Quote", "Quote", "<w:i/>", '<w:ind w:left="720" w:right="720"/>')
              + style("ListParagraph", "List Paragraph", "", '<w:spacing w:after="60"/>')
              + style("Code", "Code", '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/><w:sz w:val="20"/>')
              + "</w:styles>")
    footer = (f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:ftr {ns}><w:p><w:pPr><w:jc w:val="center"/></w:pPr>'
              '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>'
              '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>')
    now = _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    core = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties '
            'xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" '
            'xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
            f'<dc:title>{x(doc.get("title", ""))}</dc:title><dc:creator>{x(doc.get("author", ""))}</dc:creator>'
            f'<dcterms:created xsi:type="dcterms:W3CDTF">{now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">{now}</dcterms:modified>'
            '</cp:coreProperties>')
    ct = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
          '<Default Extension="xml" ContentType="application/xml"/>'
          '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
          '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
          '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>'
          '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>')
    rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
            '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
            '</Relationships>')
    doc_rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
                '<Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>'
                '</Relationships>')
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", ct)
        z.writestr("_rels/.rels", rels)
        z.writestr("word/_rels/document.xml.rels", doc_rels)
        z.writestr("word/document.xml", document)
        z.writestr("word/styles.xml", styles)
        z.writestr("word/footer1.xml", footer)
        z.writestr("docProps/core.xml", core)


# --------------------------------------------------------------------------------------
# Standard Novel Submission Manuscript Format (.docx)
# US Letter, 1" margins, 12pt Times New Roman black, double-spaced, left-aligned,
# 0.5" first-line indents, dedicated unnumbered title page, right-aligned ALL-CAPS
# running header (LASTNAME / SHORT TITLE / Page #) starting on page 1, fresh-page
# chapters dropped down from top, centered # or * * * scene breaks, centered The End.
# --------------------------------------------------------------------------------------

def _ms_clean_text(text: str, is_first: bool = False) -> str:
    s = str(text or "")
    # Collapse double/multiple spaces after sentence-ending punctuation into one space
    s = re.sub(r'([.!?]["”’\')\]]?)[ \t]{2,}', r'\1 ', s)
    if is_first:
        # Remove manual leading tabs/spaces so paragraph formatting controls the 0.5" indent
        s = s.lstrip(" \t")
    return s


def _ms_runs(runs, is_heading: bool = False):
    font = "Times New Roman"
    out = []
    for idx, r in enumerate(runs):
        text = _ms_clean_text(r.get("text", ""), is_first=(idx == 0))
        if not text:
            continue
        props = [
            f'<w:rFonts w:ascii="{font}" w:hAnsi="{font}" w:cs="{font}" w:eastAsia="{font}"/>',
            '<w:color w:val="000000"/>',
            '<w:sz w:val="24"/><w:szCs w:val="24"/>',
        ]
        if r.get("b") and not is_heading:
            props.append("<w:b/>")
        # Standard manuscript format prefers italics over underlining for emphasis
        if r.get("i") or r.get("u"):
            props.append("<w:i/>")
        if r.get("s"):
            props.append("<w:strike/>")
        if r.get("sup"):
            props.append('<w:vertAlign w:val="superscript"/>')
        if r.get("sub"):
            props.append('<w:vertAlign w:val="subscript"/>')
        rpr = f"<w:rPr>{''.join(props)}</w:rPr>"
        parts = text.split("\n")
        for i, part in enumerate(parts):
            if i:
                out.append(f"<w:r>{rpr}<w:br/></w:r>")
            if part:
                out.append(f'<w:r>{rpr}<w:t xml:space="preserve">{x(part)}</w:t></w:r>')
    return "".join(out)


def _ms_plain_run(text: str, italic: bool = False):
    font = "Times New Roman"
    rpr = (
        f'<w:rPr><w:rFonts w:ascii="{font}" w:hAnsi="{font}" w:cs="{font}" w:eastAsia="{font}"/>'
        f'<w:color w:val="000000"/><w:sz w:val="24"/><w:szCs w:val="24"/>'
        f'{"<w:i/>" if italic else ""}</w:rPr>'
    )
    return f'<w:r>{rpr}<w:t xml:space="preserve">{x(text)}</w:t></w:r>'


def _approx_words(blocks) -> int:
    total = 0
    for b in blocks:
        if b.get("type") in ("hr", "pagebreak", "image"):
            continue
        if b.get("type") == "table":
            for row in b.get("rows", []):
                for cell in row:
                    total += len(re.findall(r"[\w'’-]+", plain(cell.get("runs", []))))
        else:
            total += len(re.findall(r"[\w'’-]+", plain(b.get("runs", []))))
    if total >= 1000:
        return int(round(total / 1000.0) * 1000)
    if total >= 100:
        return int(round(total / 100.0) * 100)
    return total


def to_manuscript_docx(doc, blocks, path):
    sub = dict(doc.get("submission") or {})
    title = str(doc.get("title") or "UNTITLED").strip()
    author = str(doc.get("author") or sub.get("penName") or "").strip()
    last_name = str(sub.get("lastName") or (author.split()[-1] if author else "AUTHOR")).strip().upper()
    short_title = str(sub.get("shortTitle") or title).strip().upper()
    genre = str(sub.get("genre") or "").strip()
    contact_lines = [ln.strip() for ln in str(sub.get("contact") or "").splitlines() if ln.strip()]
    agent_lines = [ln.strip() for ln in str(sub.get("agent") or "").splitlines() if ln.strip()]
    scene_break = str(sub.get("sceneBreak") or "#").strip() or "#"
    end_mark = sub.get("endMark", "The End")
    if end_mark is None:
        end_mark = "The End"
    end_mark = str(end_mark).strip()

    approx = sub.get("approxWords") or _approx_words(blocks)
    word_line = f"About {int(approx):,} words"

    ns = (
        'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
    )

    body = []

    # ---- SECTION 1: Standard Submission Title Page (no header, no page number) ----
    left_paras = []
    if contact_lines:
        for ln in contact_lines:
            left_paras.append(f'<w:p><w:pPr><w:pStyle w:val="TitleMeta"/></w:pPr>{_ms_plain_run(ln)}</w:p>')
    elif author:
        left_paras.append(f'<w:p><w:pPr><w:pStyle w:val="TitleMeta"/></w:pPr>{_ms_plain_run(author)}</w:p>')
    else:
        left_paras.append('<w:p><w:pPr><w:pStyle w:val="TitleMeta"/></w:pPr></w:p>')
    if agent_lines:
        left_paras.append('<w:p><w:pPr><w:pStyle w:val="TitleMeta"/></w:pPr></w:p>')
        for ln in agent_lines:
            left_paras.append(f'<w:p><w:pPr><w:pStyle w:val="TitleMeta"/></w:pPr>{_ms_plain_run(ln)}</w:p>')

    right_paras = [
        f'<w:p><w:pPr><w:pStyle w:val="TitleMeta"/><w:jc w:val="right"/></w:pPr>{_ms_plain_run(word_line)}</w:p>'
    ]
    if genre:
        right_paras.append(
            f'<w:p><w:pPr><w:pStyle w:val="TitleMeta"/><w:jc w:val="right"/></w:pPr>{_ms_plain_run(genre)}</w:p>'
        )

    no_borders = "".join(
        f'<w:{side} w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        for side in ("top", "left", "bottom", "right", "insideH", "insideV")
    )
    title_tbl = (
        f'<w:tbl><w:tblPr><w:tblW w:w="9360" w:type="dxa"/><w:tblBorders>{no_borders}</w:tblBorders></w:tblPr>'
        '<w:tblGrid><w:gridCol w:w="5400"/><w:gridCol w:w="3960"/></w:tblGrid>'
        '<w:tr>'
        f'<w:tc><w:tcPr><w:tcW w:w="5400" w:type="dxa"/></w:tcPr>{"".join(left_paras)}</w:tc>'
        f'<w:tc><w:tcPr><w:tcW w:w="3960" w:type="dxa"/></w:tcPr>{"".join(right_paras)}</w:tc>'
        '</w:tr></w:tbl>'
    )
    body.append(title_tbl)

    # Centered title & byline roughly halfway down the title page
    body.append(
        '<w:p><w:pPr><w:pStyle w:val="CenteredLine"/><w:spacing w:before="3360" w:after="0" w:line="480" w:lineRule="auto"/></w:pPr>'
        f'{_ms_plain_run(title.upper())}</w:p>'
    )
    if author:
        body.append(f'<w:p><w:pPr><w:pStyle w:val="CenteredLine"/></w:pPr>{_ms_plain_run("by")}</w:p>')
        body.append(f'<w:p><w:pPr><w:pStyle w:val="CenteredLine"/></w:pPr>{_ms_plain_run(author)}</w:p>')

    # Next-page section break ending Section 1 (Title Page has no header/page number)
    title_sect = (
        '<w:p><w:pPr><w:sectPr>'
        '<w:type w:val="nextPage"/>'
        '<w:pgSz w:w="12240" w:h="15840"/>'
        '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>'
        '</w:sectPr></w:pPr></w:p>'
    )
    body.append(title_sect)

    # ---- SECTION 2: Manuscript Body (Page 1 onward, with running header) ----
    has_body_output = False
    pending_page_break = False

    for b in blocks:
        t = b["type"]
        q = b.get("quote", 0)
        if t == "pagebreak":
            if has_body_output:
                pending_page_break = True
            continue

        if t == "h1":
            # Every chapter starts on a fresh page (except the very first chapter right after title section break)
            brk = "<w:pageBreakBefore/>" if (has_body_output or pending_page_break) else ""
            pending_page_break = False
            # Place chapter heading ~5 lines down from top margin, followed by double-spaced gap
            body.append(
                f'<w:p><w:pPr><w:pStyle w:val="ChapterHeading"/>{brk}</w:pPr>{_ms_runs(b["runs"], is_heading=True)}</w:p>'
            )
            has_body_output = True
        elif t in ("h2", "h3"):
            brk = "<w:pageBreakBefore/>" if pending_page_break else ""
            pending_page_break = False
            body.append(
                f'<w:p><w:pPr><w:pStyle w:val="SubHeading"/>{brk}</w:pPr>{_ms_runs(b["runs"], is_heading=True)}</w:p>'
            )
            has_body_output = True
        elif t == "hr":
            pending_page_break = False
            body.append(f'<w:p><w:pPr><w:pStyle w:val="SceneBreak"/></w:pPr>{_ms_plain_run(scene_break)}</w:p>')
            has_body_output = True
        elif t == "li":
            brk = "<w:pageBreakBefore/>" if pending_page_break else ""
            pending_page_break = False
            lvl = b.get("level", 1)
            prefix = f"{b.get('number', 1)}. " if b.get("ordered") else "- "
            ind = f'<w:ind w:left="{lvl * 720}" w:hanging="360"/>'
            body.append(
                f'<w:p><w:pPr><w:pStyle w:val="ManuscriptPlain"/>{brk}{ind}</w:pPr>{_ms_plain_run(prefix)}{_ms_runs(b["runs"])}</w:p>'
            )
            has_body_output = True
        elif t == "table":
            pending_page_break = False
            width = max(len(r) for r in b["rows"])
            grid = "".join('<w:gridCol w:w="2400"/>' for _ in range(width))
            rows_xml = []
            for row in b["rows"]:
                cells = []
                for c in row + [{"runs": [], "header": False}] * (width - len(row)):
                    cells.append(
                        f'<w:tc><w:p><w:pPr><w:pStyle w:val="ManuscriptPlain"/></w:pPr>{_ms_runs(c["runs"])}</w:p></w:tc>'
                    )
                rows_xml.append("<w:tr>" + "".join(cells) + "</w:tr>")
            borders = "".join(
                f'<w:{s} w:val="single" w:sz="4" w:space="0" w:color="000000"/>'
                for s in ("top", "left", "bottom", "right", "insideH", "insideV")
            )
            body.append(
                f'<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>{borders}</w:tblBorders></w:tblPr>'
                f'<w:tblGrid>{grid}</w:tblGrid>{"".join(rows_xml)}</w:tbl>'
            )
            has_body_output = True
        elif t == "image":
            pending_page_break = False
            body.append(
                f'<w:p><w:pPr><w:pStyle w:val="CenteredLine"/></w:pPr>{_ms_plain_run("[Illustration: " + plain(b["runs"]) + "]")}</w:p>'
            )
            has_body_output = True
        else:
            runs_xml = _ms_runs(b["runs"])
            if not runs_xml:
                continue
            brk = "<w:pageBreakBefore/>" if pending_page_break else ""
            pending_page_break = False
            if q:
                ind = f'<w:ind w:left="{q * 720}" w:right="{q * 720}" w:firstLine="0"/>'
                body.append(f'<w:p><w:pPr><w:pStyle w:val="ManuscriptPlain"/>{brk}{ind}</w:pPr>{runs_xml}</w:p>')
            else:
                body.append(f'<w:p><w:pPr><w:pStyle w:val="Normal"/>{brk}</w:pPr>{runs_xml}</w:p>')
            has_body_output = True

    # Centered "The End" after the final line
    if end_mark:
        body.append(
            '<w:p><w:pPr><w:pStyle w:val="CenteredLine"/><w:spacing w:before="480" w:after="0" w:line="480" w:lineRule="auto"/></w:pPr>'
            f'{_ms_plain_run(end_mark)}</w:p>'
        )

    # Final Section 2 properties: US Letter, 1" margins, running header, page numbering starting at 1
    body_sect = (
        '<w:sectPr>'
        '<w:headerReference w:type="default" r:id="rIdHeader"/>'
        '<w:pgNumType w:start="1"/>'
        '<w:pgSz w:w="12240" w:h="15840"/>'
        '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>'
        '</w:sectPr>'
    )
    document = (
        f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        f'<w:document {ns}><w:body>{"".join(body)}{body_sect}</w:body></w:document>'
    )

    rpr_std = (
        '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman" w:eastAsia="Times New Roman"/>'
        '<w:color w:val="000000"/><w:sz w:val="24"/><w:szCs w:val="24"/>'
    )

    def mk_style(sid, name, ppr, rpr="", based="Normal", nxt="Normal"):
        return (
            f'<w:style w:type="paragraph" w:styleId="{sid}"><w:name w:val="{name}"/>'
            f'<w:basedOn w:val="{based}"/><w:next w:val="{nxt}"/><w:qFormat/>'
            f'<w:pPr>{ppr}</w:pPr>{f"<w:rPr>{rpr}</w:rPr>" if rpr else ""}</w:style>'
        )

    styles = (
        f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles {ns}>'
        f'<w:docDefaults><w:rPrDefault><w:rPr>{rpr_std}<w:lang w:val="en-US"/></w:rPr></w:rPrDefault>'
        '<w:pPrDefault><w:pPr><w:jc w:val="left"/><w:spacing w:before="0" w:after="0" w:line="480" w:lineRule="auto"/>'
        '<w:ind w:firstLine="720"/></w:pPr></w:pPrDefault></w:docDefaults>'
        '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/>'
        '<w:pPr><w:jc w:val="left"/><w:spacing w:before="0" w:after="0" w:line="480" w:lineRule="auto"/><w:ind w:firstLine="720"/></w:pPr></w:style>'
        + mk_style("TitleMeta", "Title Meta", '<w:jc w:val="left"/><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:firstLine="0"/>')
        + mk_style("ManuscriptPlain", "Manuscript Plain", '<w:jc w:val="left"/><w:spacing w:before="0" w:after="0" w:line="480" w:lineRule="auto"/><w:ind w:firstLine="0"/>')
        + mk_style("CenteredLine", "Centered Line", '<w:jc w:val="center"/><w:spacing w:before="0" w:after="0" w:line="480" w:lineRule="auto"/><w:ind w:firstLine="0"/>')
        + mk_style("ChapterHeading", "Chapter Heading", '<w:keepNext/><w:jc w:val="center"/><w:spacing w:before="2400" w:after="480" w:line="480" w:lineRule="auto"/><w:ind w:firstLine="0"/><w:outlineLvl w:val="0"/>')
        + mk_style("SubHeading", "Sub Heading", '<w:keepNext/><w:jc w:val="center"/><w:spacing w:before="480" w:after="240" w:line="480" w:lineRule="auto"/><w:ind w:firstLine="0"/><w:outlineLvl w:val="1"/>')
        + mk_style("SceneBreak", "Scene Break", '<w:jc w:val="center"/><w:spacing w:before="0" w:after="0" w:line="480" w:lineRule="auto"/><w:ind w:firstLine="0"/>')
        + "</w:styles>"
    )

    header_label = f"{last_name} / {short_title} / "
    header = (
        f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:hdr {ns}>'
        '<w:p><w:pPr><w:jc w:val="right"/><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:firstLine="0"/></w:pPr>'
        f'{_ms_plain_run(header_label)}'
        f'<w:r><w:rPr>{rpr_std}</w:rPr><w:fldChar w:fldCharType="begin"/></w:r>'
        f'<w:r><w:rPr>{rpr_std}</w:rPr><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>'
        f'<w:r><w:rPr>{rpr_std}</w:rPr><w:fldChar w:fldCharType="separate"/></w:r>'
        f'<w:r><w:rPr>{rpr_std}</w:rPr><w:t>1</w:t></w:r>'
        f'<w:r><w:rPr>{rpr_std}</w:rPr><w:fldChar w:fldCharType="end"/></w:r>'
        '</w:p></w:hdr>'
    )

    now = _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    core = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties '
        'xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" '
        'xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
        f'<dc:title>{x(title)}</dc:title><dc:creator>{x(author)}</dc:creator>'
        f'<dcterms:created xsi:type="dcterms:W3CDTF">{now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">{now}</dcterms:modified>'
        '</cp:coreProperties>'
    )
    ct = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
        '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>'
        '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>'
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
        '</Relationships>'
    )
    doc_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        '<Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>'
        '</Relationships>'
    )
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", ct)
        z.writestr("_rels/.rels", rels)
        z.writestr("word/_rels/document.xml.rels", doc_rels)
        z.writestr("word/document.xml", document)
        z.writestr("word/styles.xml", styles)
        z.writestr("word/header1.xml", header)
        z.writestr("docProps/core.xml", core)


# --------------------------------------------------------------------------------------
# ODT (OpenDocument Text)
# --------------------------------------------------------------------------------------

def to_odt(doc, blocks, st, path):
    font = "Times New Roman" if st["font"] == "serif" else "Helvetica"
    fs = st["fontSize"]
    spans = {}

    def span_style(r):
        key = tuple(k for k in ("b", "i", "u", "s", "sup", "sub", "code") if r.get(k))
        if not key:
            return None
        if key not in spans:
            props = []
            if "b" in key:
                props.append('fo:font-weight="bold"')
            if "i" in key:
                props.append('fo:font-style="italic"')
            if "u" in key:
                props.append('style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"')
            if "s" in key:
                props.append('style:text-line-through-style="solid"')
            if "sup" in key:
                props.append('style:text-position="super 58%"')
            if "sub" in key:
                props.append('style:text-position="sub 58%"')
            if "code" in key:
                props.append('style:font-name="Courier New"')
            spans[key] = (f"T{len(spans) + 1}", " ".join(props))
        return spans[key][0]

    def runs_xml(runs):
        out = []
        for r in runs:
            sname = span_style(r)
            parts = r["text"].split("\n")
            txt = "<text:line-break/>".join(re.sub(r"  +", lambda m: " " + f'<text:s text:c="{len(m.group(0)) - 1}"/>', x(p)) for p in parts)
            out.append(f'<text:span text:style-name="{sname}">{txt}</text:span>' if sname else txt)
        return "".join(out)

    para_styles = {}

    def pstyle(align=None, quote=0, pagebreak=False, parent="Body", indent=False):
        key = (align or "", quote, pagebreak, parent, bool(indent))
        if key[:3] == ("", 0, False) and not indent:
            return parent
        if key not in para_styles:
            props = []
            if align:
                props.append(f'fo:text-align="{ {"left": "start", "right": "end"}.get(align, align) }"')
            if quote:
                props.append(f'fo:margin-left="{quote * 0.5}in" fo:margin-right="{quote * 0.5}in"')
            elif indent:
                props.append('fo:text-indent="0.5in"')
            if pagebreak:
                props.append('fo:break-before="page"')
            para_styles[key] = (f"P{len(para_styles) + 1}", " ".join(props), parent)
        return para_styles[key][0]

    body = []
    pending_break = False
    if st.get("titlePage"):
        body.append(f'<text:p text:style-name="Title">{x(doc.get("title", ""))}</text:p>')
        if doc.get("author"):
            body.append(f'<text:p text:style-name="Subtitle">{x(doc["author"])}</text:p>')
        pending_break = True
    open_lists = []  # stack of ordered flags

    def close_lists(to_level):
        while len(open_lists) > to_level:
            open_lists.pop()
            body.append("</text:list-item></text:list>")

    for b in blocks:
        t = b["type"]
        if t != "li" and not b.get("cont"):
            close_lists(0)
        if t == "pagebreak":
            pending_break = True
            continue
        brk = pending_break
        pending_break = False
        if t in ("h1", "h2", "h3"):
            lvl = int(t[1])
            name = pstyle(b.get("align"), 0, brk, f"Heading_20_{lvl}")
            body.append(f'<text:h text:style-name="{name}" text:outline-level="{lvl}">{runs_xml(b["runs"])}</text:h>')
        elif t == "li":
            lvl = b.get("level", 1)
            ordered = bool(b.get("ordered"))
            if len(open_lists) >= lvl:
                close_lists(lvl)
                if open_lists[lvl - 1] != ordered:
                    close_lists(lvl - 1)
                else:
                    body.append("</text:list-item><text:list-item>")
            while len(open_lists) < lvl:
                open_lists.append(ordered)
                body.append(f'<text:list text:style-name="{"LO" if ordered else "LB"}"><text:list-item>')
            body.append(f'<text:p text:style-name="{pstyle(b.get("align"), 0, brk, "List")}">{runs_xml(b["runs"])}</text:p>')
        elif t == "hr":
            body.append(f'<text:p text:style-name="{pstyle("center", 0, brk)}">* * *</text:p>')
        elif t == "image":
            body.append(f'<text:p text:style-name="{pstyle("center", 0, brk)}">[Image: {x(plain(b["runs"]))}]</text:p>')
        elif t == "code":
            body.append(f'<text:p text:style-name="Code">{runs_xml(b["runs"])}</text:p>')
        elif t == "table":
            width = max(len(r) for r in b["rows"])
            tid = f"Table{len(body)}"
            rows = []
            for row in b["rows"]:
                cells = []
                for c in row + [{"runs": [], "header": False}] * (width - len(row)):
                    runs = [Run(r, b=True) for r in c["runs"]] if c["header"] else c["runs"]
                    cells.append(f'<table:table-cell table:style-name="Cell" office:value-type="string"><text:p text:style-name="Body">{runs_xml(runs)}</text:p></table:table-cell>')
                rows.append("<table:table-row>" + "".join(cells) + "</table:table-row>")
            body.append(f'<table:table table:name="{tid}"><table:table-column table:number-columns-repeated="{width}"/>{"".join(rows)}</table:table>')
        else:
            name = pstyle(b.get("align"), b.get("quote", 0), brk, indent=bool(b.get("indent")))
            body.append(f'<text:p text:style-name="{name}">{runs_xml(b["runs"])}</text:p>')
    close_lists(0)

    auto = []
    for key, (name, props, parent) in para_styles.items():
        italic = '<style:text-properties fo:font-style="italic"/>' if key[1] else ""
        auto.append(f'<style:style style:name="{name}" style:family="paragraph" style:parent-style-name="{parent}"><style:paragraph-properties {props}/>{italic}</style:style>')
    for key, (name, props) in spans.items():
        auto.append(f'<style:style style:name="{name}" style:family="text"><style:text-properties {props}/></style:style>')
    auto.append('<style:style style:name="Cell" style:family="table-cell"><style:table-cell-properties fo:padding="0.05in" fo:border="0.5pt solid #888888"/></style:style>')

    NS = ('xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" '
          'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" '
          'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" '
          'xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" office:version="1.3"')
    fontdecls = (f'<office:font-face-decls><style:font-face style:name="{font}" svg:font-family="&apos;{font}&apos;"/>'
                 '<style:font-face style:name="Courier New" svg:font-family="&apos;Courier New&apos;"/></office:font-face-decls>')
    content = (f'<?xml version="1.0" encoding="UTF-8"?>\n<office:document-content {NS}>{fontdecls}'
               f'<office:automatic-styles>{"".join(auto)}</office:automatic-styles>'
               f'<office:body><office:text>{"".join(body)}</office:text></office:body></office:document-content>')
    w, h = ("8.268in", "11.693in") if st["pageSize"] == "a4" else ("8.5in", "11in")
    lh = f"{int(st['lineSpacing'] * 100)}%"
    footer = ('<style:footer><text:p text:style-name="Footer"><text:page-number text:select-page="current">1</text:page-number></text:p></style:footer>'
              if st.get("pageNumbers") else "")

    def ps(name, parent, ppr, tpr, display=None, nxt=None, cls="text"):
        disp = ""  # LibreOffice rejects styles.xml when display names clash with its built-ins
        nx = f' style:next-style-name="{nxt}"' if nxt else ""
        par = f' style:parent-style-name="{parent}"' if parent else ""
        return (f'<style:style style:name="{name}"{disp} style:family="paragraph"{par}{nx} style:class="{cls}">'
                f'<style:paragraph-properties {ppr}/><style:text-properties {tpr}/></style:style>')
    bullets = "".join(f'<text:list-level-style-bullet text:level="{i}" text:bullet-char="•"><style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" text:list-tab-stop-position="{0.25 * i + 0.25}in" fo:text-indent="-0.25in" fo:margin-left="{0.25 * i + 0.25}in"/></style:list-level-properties></text:list-level-style-bullet>' for i in range(1, 6))
    numbers = "".join(f'<text:list-level-style-number text:level="{i}" style:num-suffix="." style:num-format="1"><style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" text:list-tab-stop-position="{0.25 * i + 0.25}in" fo:text-indent="-0.25in" fo:margin-left="{0.25 * i + 0.25}in"/></style:list-level-properties></text:list-level-style-number>' for i in range(1, 6))
    styles = (f'<?xml version="1.0" encoding="UTF-8"?>\n<office:document-styles {NS}>{fontdecls}<office:styles>'
              f'<style:default-style style:family="paragraph"><style:text-properties style:font-name="{font}" fo:font-size="{fs}pt" fo:language="en" fo:country="US"/></style:default-style>'
              + ps("Standard", None, "", f'style:font-name="{font}" fo:font-size="{fs}pt"')
              + ps("Body", "Standard", f'fo:margin-bottom="0.08in" fo:line-height="{lh}"', "", "Text Body")
              + ps("List", "Body", 'fo:margin-bottom="0.03in"', "")
              + ps("Title", "Standard", 'fo:text-align="center" fo:margin-top="2.5in" fo:margin-bottom="0.3in"', f'fo:font-size="{fs * 2 + 4}pt" fo:font-weight="bold"', cls="chapter")
              + ps("Subtitle", "Standard", 'fo:text-align="center" fo:break-after="page"', f'fo:font-size="{int(fs * 1.3)}pt" fo:font-style="italic"', cls="chapter")
              + ps("Heading_20_1", "Standard", 'fo:margin-top="0.3in" fo:margin-bottom="0.15in" fo:keep-with-next="always"', f'fo:font-size="{fs * 2}pt" fo:font-weight="bold"', "Heading 1", "Body")
              + ps("Heading_20_2", "Standard", 'fo:margin-top="0.22in" fo:margin-bottom="0.1in" fo:keep-with-next="always"', f'fo:font-size="{int(fs * 1.5)}pt" fo:font-weight="bold"', "Heading 2", "Body")
              + ps("Heading_20_3", "Standard", 'fo:margin-top="0.15in" fo:margin-bottom="0.08in" fo:keep-with-next="always"', f'fo:font-size="{int(fs * 1.2)}pt" fo:font-weight="bold" fo:font-style="italic"', "Heading 3", "Body")
              + ps("Code", "Standard", 'fo:margin-bottom="0.08in"', 'style:font-name="Courier New" fo:font-size="10pt"')
              + ps("Footer", "Standard", 'fo:text-align="center"', 'fo:font-size="10pt"')
              + f'<text:list-style style:name="LB">{bullets}</text:list-style><text:list-style style:name="LO">{numbers}</text:list-style>'
              + '</office:styles><office:automatic-styles>'
              f'<style:page-layout style:name="PL"><style:page-layout-properties fo:page-width="{w}" fo:page-height="{h}" fo:margin-top="1in" fo:margin-bottom="0.7in" fo:margin-left="1in" fo:margin-right="1in"/>'
              '<style:footer-style><style:header-footer-properties fo:min-height="0.3in" fo:margin-top="0.2in"/></style:footer-style></style:page-layout>'
              f'</office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="PL">{footer}</style:master-page></office:master-styles></office:document-styles>')
    meta = (f'<?xml version="1.0" encoding="UTF-8"?>\n<office:document-meta {NS}><office:meta><dc:title>{x(doc.get("title", ""))}</dc:title>'
            f'<meta:initial-creator>{x(doc.get("author", ""))}</meta:initial-creator><meta:generator>Zoadra Docuwriter</meta:generator></office:meta></office:document-meta>')
    manifest = ('<?xml version="1.0" encoding="UTF-8"?>\n<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">'
                '<manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/>'
                '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>'
                '<manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>'
                '<manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/></manifest:manifest>')
    with zipfile.ZipFile(path, "w") as z:
        z.writestr(zipfile.ZipInfo("mimetype"), "application/vnd.oasis.opendocument.text", compress_type=zipfile.ZIP_STORED)
        for name, data in (("content.xml", content), ("styles.xml", styles), ("meta.xml", meta), ("META-INF/manifest.xml", manifest)):
            z.writestr(name, data, compress_type=zipfile.ZIP_DEFLATED)


# --------------------------------------------------------------------------------------
# PDF (hand-built, standard 14 fonts, WinAnsi encoding)
# --------------------------------------------------------------------------------------

def to_ansi(t: str) -> bytes:
    out = bytearray()
    for ch in t:
        try:
            out += ch.encode("cp1252")
        except UnicodeEncodeError:
            alt = {"‑": "-", "−": "-", " ": " ", "​": "", " ": " "}.get(ch)
            if alt is None:
                alt = unicodedata.normalize("NFKD", ch).encode("cp1252", "ignore").decode("cp1252") or "?"
            out += alt.encode("cp1252", "replace")
    return bytes(out)


class PDF:
    def __init__(self, st, doc):
        self.st = st
        self.doc = doc
        self.W, self.H = (595.28, 841.89) if st["pageSize"] == "a4" else (612.0, 792.0)
        self.M = 72.0
        fam = ("Times-Roman", "Times-Bold", "Times-Italic", "Times-BoldItalic") if st["font"] == "serif" else \
              ("Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique")
        self.fonts = {(False, False): fam[0], (True, False): fam[1], (False, True): fam[2], (True, True): fam[3], "code": "Courier"}
        self.font_ids = {name: f"F{i + 1}" for i, name in enumerate(sorted(set(self.fonts.values())))}
        self.pages = []
        self.ops = None
        self.y = 0
        self.new_page()

    def font_for(self, r):
        if r.get("code"):
            return self.fonts["code"]
        return self.fonts[(bool(r.get("b")), bool(r.get("i")))]

    def width(self, text: str, font: str, size: float) -> float:
        ws = WIDTHS[font]
        return sum(ws[b] for b in to_ansi(text)) * size / 1000.0

    def new_page(self):
        self.ops = []
        self.pages.append(self.ops)
        self.y = self.H - self.M

    def ensure(self, h):
        if self.y - h < self.M:
            self.new_page()

    @staticmethod
    def esc(b: bytes) -> bytes:
        return b.replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)")

    def text(self, x, y, s, font, size):
        self.ops.append(b"BT /%s %.2f Tf %.2f %.2f Td (" % (self.font_ids[font].encode(), size, x, y) + self.esc(to_ansi(s)) + b") Tj ET")

    def line(self, x1, y1, x2, y2, w=0.6, gray=0.0):
        self.ops.append(b"%.2f G %.2f w %.2f %.2f m %.2f %.2f l S 0 G" % (gray, w, x1, y1, x2, y2))

    def paragraph(self, runs, size, left=0.0, right=0.0, align=None, lead=1.0, first_prefix=None, space_after=None, first_indent=0.0):
        """Wrap styled runs into lines and draw them."""
        maxw = self.W - 2 * self.M - left - right
        words = []  # (text, run, is_space)
        for r in runs:
            for piece in re.split(r"(\s+)", r["text"]):
                if piece == "":
                    continue
                if "\n" in piece:
                    words.append(("\n", r, True))
                    continue
                words.append((piece, r, piece.isspace()))
        lines, cur, curw = [], [], 0.0
        for w_ in words:
            text, r, sp = w_
            if text == "\n":
                lines.append((cur, True))
                cur, curw = [], 0.0
                continue
            sz = size * (0.7 if r.get("sup") or r.get("sub") else 1)
            ww = self.width(" " if sp else text, self.font_for(r), sz)
            if sp and not cur:
                continue
            line_maxw = maxw - (first_indent if not lines and align not in ("center", "right") else 0.0)
            if not sp and curw + ww > line_maxw and cur:
                while cur and cur[-1][2]:
                    curw -= cur[-1][3]
                    cur.pop()
                lines.append((cur, False))
                cur, curw = [], 0.0
            cur.append((" " if sp else text, r, sp, ww, sz))
            curw += ww
        while cur and cur[-1][2]:
            cur.pop()
        lines.append((cur, True))
        lh = size * 1.25 * lead
        for li, (ln, last) in enumerate(lines):
            self.ensure(lh)
            self.y -= lh
            total = sum(p[3] for p in ln)
            line_indent = first_indent if li == 0 and align not in ("center", "right") else 0.0
            line_maxw = maxw - line_indent
            x0 = self.M + left + line_indent
            gap_extra = 0.0
            if align == "center":
                x0 += (maxw - total) / 2
            elif align == "right":
                x0 += maxw - total
            elif align == "justify" and not last:
                spaces = sum(1 for p in ln if p[2])
                if spaces:
                    gap_extra = (line_maxw - total) / spaces
            if li == 0 and first_prefix:
                self.text(self.M + left - 16, self.y, first_prefix, self.fonts[(False, False)], size)
            x = x0
            for text, r, sp, ww, sz in ln:
                if not sp:
                    yy = self.y + (size * 0.35 if r.get("sup") else -size * 0.15 if r.get("sub") else 0)
                    self.text(x, yy, text, self.font_for(r), sz)
                    if r.get("u"):
                        self.line(x, self.y - 1.5, x + ww, self.y - 1.5, 0.5)
                    if r.get("s"):
                        self.line(x, self.y + size * 0.3, x + ww, self.y + size * 0.3, 0.5)
                else:
                    if r.get("u"):
                        self.line(x, self.y - 1.5, x + ww + gap_extra, self.y - 1.5, 0.5)
                    x += gap_extra
                x += ww
        self.y -= size * 0.55 if space_after is None else space_after

    def build(self, blocks):
        st = self.st
        size = float(st["fontSize"])
        lead = float(st["lineSpacing"])
        if st.get("titlePage"):
            self.y = self.H * 0.62
            self.paragraph([Run(text=self.doc.get("title", ""), b=True)], size * 2.2, align="center", space_after=size)
            if self.doc.get("author"):
                self.paragraph([Run(text=self.doc["author"], i=True)], size * 1.3, align="center")
            self.new_page()
        for b in blocks:
            t = b["type"]
            q = b.get("quote", 0) * 30.0
            if t in ("h1", "h2", "h3"):
                hs = {"h1": 2.0, "h2": 1.5, "h3": 1.2}[t]
                self.ensure(size * hs * 3)
                self.y -= size * (1.2 if t == "h1" else 0.8)
                self.paragraph([Run(r, b=True) for r in b["runs"]], size * hs, align=b.get("align"), space_after=size * 0.6)
            elif t == "li":
                lvl = b.get("level", 1)
                marker = f"{b.get('number')}." if b.get("ordered") else "•"
                self.paragraph(b["runs"], size, left=18.0 * lvl + q, align=b.get("align"), lead=lead, first_prefix=marker, space_after=size * 0.25)
            elif t == "hr":
                self.ensure(size * 2)
                self.y -= size
                self.paragraph([Run(text="*   *   *")], size, align="center")
            elif t == "pagebreak":
                self.new_page()
            elif t == "code":
                for line_ in plain(b["runs"]).split("\n"):
                    self.paragraph([Run(text=line_ or " ", code=True)], size * 0.85, left=12, space_after=0)
                self.y -= size * 0.5
            elif t == "image":
                self.paragraph([Run(text=f"[Image: {plain(b['runs'])}]", i=True)], size, align="center")
            elif t == "table":
                self.table(b["rows"], size * 0.9)
            else:
                if q:
                    top = self.y
                    page = len(self.pages)
                    self.paragraph([Run(r, i=True) for r in b["runs"]], size, left=q, right=q, align=b.get("align"), lead=lead)
                    if len(self.pages) == page:
                        self.line(self.M + q - 10, top - 2, self.M + q - 10, self.y + size * 0.4, 1.2, 0.55)
                else:
                    self.paragraph(b["runs"], size, align=b.get("align") or "left", lead=lead, first_indent=36.0 if b.get("indent") else 0.0)

    def table(self, rows, size):
        width = max(len(r) for r in rows)
        colw = (self.W - 2 * self.M) / width
        for row in rows:
            cells = row + [{"runs": [], "header": False}] * (width - len(row))
            # measure by drawing into a scratch page
            heights = []
            for c in cells:
                text = plain(c["runs"])
                n = 1
                cur = 0.0
                for word in text.split():
                    ww = self.width(word + " ", self.fonts[(c["header"], False)], size)
                    if cur + ww > colw - 8 and cur:
                        n += 1
                        cur = 0.0
                    cur += ww
                heights.append(n * size * 1.25 + 8)
            h = max(heights)
            self.ensure(h)
            top = self.y
            for i, c in enumerate(cells):
                x0 = self.M + i * colw
                self.ops.append(b"0.5 G 0.5 w %.2f %.2f %.2f %.2f re S 0 G" % (x0, top - h, colw, h))
                save_y, save_m = self.y, self.M
                self.y = top - 2
                runs = [Run(r, b=True) for r in c["runs"]] if c["header"] else c["runs"]
                self.paragraph(runs or [Run(text=" ")], size, left=x0 - self.M + 4, right=self.W - 2 * self.M - (x0 - self.M) - colw + 4, space_after=0)
                self.y = save_y
            self.y = top - h
        self.y -= size

    def save(self, path):
        objs = []

        def add(b: bytes) -> int:
            objs.append(b)
            return len(objs)
        font_obj = {}
        for name, fid in self.font_ids.items():
            enc = b"" if name == "Courier" else b" /Encoding /WinAnsiEncoding"
            font_obj[fid] = add(b"<< /Type /Font /Subtype /Type1 /BaseFont /" + name.encode() + enc + b" >>")
        pages_id = len(objs) + 1 + 2 * len(self.pages) + 1  # reserved later
        page_ids = []
        res = b"<< /Font << " + b" ".join(b"/%s %d 0 R" % (fid.encode(), oid) for fid, oid in font_obj.items()) + b" >> >>"
        total = len(self.pages)
        for n, ops in enumerate(self.pages, 1):
            if self.st.get("pageNumbers") and not (self.st.get("titlePage") and n == 1):
                num = str(n - (1 if self.st.get("titlePage") else 0))
                fnt = self.fonts[(False, False)]
                w = self.width(num, fnt, 10)
                ops.append(b"BT /%s 10 Tf %.2f %.2f Td (%s) Tj ET" % (self.font_ids[fnt].encode(), (self.W - w) / 2, self.M / 2, num.encode()))
            stream = zlib.compress(b"\n".join(ops))
            cid = add(b"<< /Length %d /Filter /FlateDecode >>\nstream\n" % len(stream) + stream + b"\nendstream")
            page_ids.append(add(b"<< /Type /Page /Parent %%PAGES%% 0 R /MediaBox [0 0 %.2f %.2f] /Resources " % (self.W, self.H) + res + b" /Contents %d 0 R >>" % cid))
        pages_id = add(b"<< /Type /Pages /Kids [" + b" ".join(b"%d 0 R" % p for p in page_ids) + b"] /Count %d >>" % total)
        for p in page_ids:
            objs[p - 1] = objs[p - 1].replace(b"%PAGES%", str(pages_id).encode())

        def pdfstr(s):
            return b"(" + self.esc(to_ansi(s)) + b")"
        info = add(b"<< /Title " + pdfstr(self.doc.get("title", "")) + b" /Author " + pdfstr(self.doc.get("author", "")) + b" /Producer (Zoadra Docuwriter) >>")
        catalog = add(b"<< /Type /Catalog /Pages %d 0 R >>" % pages_id)
        out = io.BytesIO()
        out.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        offsets = []
        for i, o in enumerate(objs, 1):
            offsets.append(out.tell())
            out.write(b"%d 0 obj\n" % i + o + b"\nendobj\n")
        xref = out.tell()
        out.write(b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1))
        for off in offsets:
            out.write(b"%010d 00000 n \n" % off)
        out.write(b"trailer\n<< /Size %d /Root %d 0 R /Info %d 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, catalog, info, xref))
        with open(path, "wb") as f:
            f.write(out.getvalue())


def to_pdf(doc, blocks, st, path):
    p = PDF(st, doc)
    p.build(blocks)
    p.save(path)


# --------------------------------------------------------------------------------------

FORMATS = {"docx", "manuscript-docx", "odt", "rtf", "pdf", "md", "txt"}


def settings_of(doc):
    s = dict(doc.get("settings") or {})
    s.setdefault("pageSize", "letter")
    s["font"] = "sans" if s.get("font") == "sans" else "serif"
    try:
        s["fontSize"] = max(8.0, min(24.0, float(s.get("fontSize") or 12)))
    except (TypeError, ValueError):
        s["fontSize"] = 12.0
    try:
        s["lineSpacing"] = max(1.0, min(3.0, float(s.get("lineSpacing") or 1.15)))
    except (TypeError, ValueError):
        s["lineSpacing"] = 1.15
    s["titlePage"] = bool(s.get("titlePage"))
    s["pageNumbers"] = s.get("pageNumbers", True) is not False
    return s


def export(doc: dict, fmt: str, out: str) -> None:
    fmt = fmt.lower()
    if fmt not in FORMATS:
        raise ValueError(f"Unknown format {fmt}. Use one of {', '.join(sorted(FORMATS))}.")
    st = settings_of(doc)
    doc = dict(doc, titlePage=st["titlePage"])
    blocks = parse_html(doc.get("html", ""))
    if fmt == "txt":
        open(out, "w", encoding="utf-8").write(to_txt(doc, blocks))
    elif fmt == "md":
        open(out, "w", encoding="utf-8").write(to_md(doc, blocks, wikilinks=doc.get("wikilinks", True), with_title=doc.get("mdTitle", True)))
    elif fmt == "rtf":
        open(out, "w", encoding="ascii", errors="replace").write(to_rtf(doc, blocks, st))
    elif fmt == "docx":
        to_docx(doc, blocks, st, out)
    elif fmt == "manuscript-docx":
        to_manuscript_docx(doc, blocks, out)
    elif fmt == "odt":
        to_odt(doc, blocks, st, out)
    elif fmt == "pdf":
        to_pdf(doc, blocks, st, out)


def main(argv=None):
    ap = argparse.ArgumentParser(description="Export a Zoadra Docuwriter document.")
    ap.add_argument("--format", required=True)
    ap.add_argument("--in", dest="inp", help="JSON file (default: stdin)")
    ap.add_argument("--out", required=True)
    a = ap.parse_args(argv)
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    try:
        raw = open(a.inp, encoding="utf-8").read() if a.inp else sys.stdin.read()
        doc = json.loads(raw)
        export(doc, a.format, a.out)
    except Exception as e:  # report cleanly to the server
        print(f"Export failed: {e}", file=sys.stderr)
        return 1
    print(json.dumps({"ok": True, "file": a.out, "message": f"Exported {a.format.upper()}."}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
