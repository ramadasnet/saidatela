from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory
from xml.etree import ElementTree as ET

public_dir = Path(__file__).resolve().parents[1] / "public"
svg = "{http://www.w3.org/2000/svg}"
ET.register_namespace("", svg[1:-1])
favicon = ET.parse(public_dir / "favicon.svg").getroot()
foreground = favicon.find(f".//{svg}g[@clip-path]/{svg}g")

icon = ET.Element(f"{svg}svg", viewBox=favicon.attrib["viewBox"])
icon.append(favicon.find(f"{svg}defs"))
ET.SubElement(icon, f"{svg}rect", width="108", height="108", fill="#1668B0")
# Center the artwork inside the maskable safe zone (radius 40% of the canvas).
foreground.set("transform", "translate(54 54) scale(1.05) translate(-54 -65.1)")
icon.append(foreground)

with TemporaryDirectory() as directory:
    source = Path(directory) / "maskable.svg"
    for size in (192, 512):
        icon.set("width", str(size))
        icon.set("height", str(size))
        ET.ElementTree(icon).write(source, encoding="utf-8")
        output = public_dir / f"dashboard-icon-maskable-{size}.png"
        run(
            ["ffmpeg", "-v", "error", "-y", "-c:v", "librsvg", "-i", source,
             "-frames:v", "1", "-pix_fmt", "rgb24", "-update", "1", output],
            check=True,
        )
