"""Build a small RSS fixture using real title formats seen in the live feed."""
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime
from pathlib import Path
from xml.sax.saxutils import escape

# (title, days_after_start, itunes:episode or None)
ITEMS = [
    ("117. Alexander the Great part 2", 0, 117),
    ("119. World Cup of Kings & Queens preview", 6, 119),
    ("123. World Cup of Kings and Queens part 1", 20, 123),
    ("124. World Cup of Kings and Queens part 2", 23, None),
    ("128. Rasputin", 35, 128),
    ("131. Burgundy: Europe's forgotten superpower", 45, 131),
    ("132. A Christmas Carol ", 48, 132),
    ("12 Days: Coronation of Charlemagne and the collapse of the Soviet Union", 50, None),
    ("12 Days: Good King Wenceslas and the first Gilbert & Sullivan", 51, None),
    ("12 Days: Port wine and Darwin sets sail", 52, None),
    ("134. Crossing the Rubicon: The rise of Julius Caesar", 60, 134),
    ("135. Crossing the Rubicon: The die is cast", 63, 135),
    ("136. 1922: The Birth of the Modern World Part 1", 66, 136),
    ("137. 1922: The Birth of the Modern World Part 2", 69, 137),
    ("248. Medieval Treason (Part 1)", 400, 248),
    ("249. Treason in Modern Britain (Part 2)", 403, 249),
    ("250. Alfred the Great: Fury of the Vikings (Part 1)", 407, 250),
    ("251. Alfred the Great: Return of the King (Part 2)", 410, 251),
    ("252. The World Cup: British Imperialism (Part 1)", 414, 252),
    ("295. The Rise of the Nazis (Part 1)", 500, 295),
    ("296. The Nazis: The Beer Hall Putsch (Part 2)", 503, 296),
    ("297. The Nazis: Hitler Takes Power (Part 3)", 507, 297),
    ("711. The Terror: Killing God (Part 5)", 1500, 711),
    ("712. The Terror: The Fall of Robespierre (Part 6)", 1503, 712),
    ("713. King Arthur: The Once & Future King (Part 1)", 1510, 713),
    ("714. King Arthur: Lancelot and the Round Table (Part 2)", 1513, 714),
    ("715. King Arthur: The Mysteries of Merlin (Part 3)", 1517, 715),
    ("716. King Arthur: The Truth Behind the Legend (Part 4)", 1520, 716),
    ("717. The Suez Crisis: Anarchy in the Middle East (Part 1)", 1527, 717),
    ("718. The Suez Crisis: Britain's Shattered Empire (Part 2)", 1530, 718),
    ("721. The Charge of the Light Brigade: Outbreak of The Crimean War (Part 1)", 1545, 721),
    ("722. The Charge of the Light Brigade: The Tsar's Terrible Siege (Part 2)", 1548, 722),
    ("723. The Charge of the Light Brigade: Crushing the Russians (Part 3)", 1552, 723),
    ("724. The Charge of the Light Brigade: Into The Valley of Death (Part 4)", 1555, 724),
    ("725. The Death of Captain Cook: At World's End (Part 1)", 1562, 725),
    ("726. The Death of Captain Cook: Massacre on the Beach (Part 2)", 1565, 726),
]

START = datetime(2022, 10, 1, 0, 5, tzinfo=timezone.utc)
DESC = ("<p>Tom and Dominic tell the story of {t}. It is a long and dramatic tale "
        "with many twists.</p><p>_______</p><p>*The Rest Is History LIVE* tickets now!</p>"
        "<p>Learn more about your ad choices. Visit podcastchoices.com/adchoices</p>")


def main(out: str) -> None:
    items = []
    for i, (title, days, epno) in enumerate(reversed(ITEMS)):
        dt = START + timedelta(days=days)
        ep = f"<itunes:episode>{epno}</itunes:episode>" if epno else ""
        items.append(f"""<item>
<title>{escape(title)}</title>
<description>{escape(DESC.format(t=title))}</description>
<pubDate>{format_datetime(dt)}</pubDate>
<itunes:episodeType>full</itunes:episodeType>{ep}
<itunes:image href="https://example.com/img/{i}.jpg"/>
<itunes:duration>{3600 + i * 61 if i % 2 else '1:02:03'}</itunes:duration>
<guid isPermaLink="false">guid-{i:04d}</guid>
<enclosure url="https://example.com/audio/{i}.mp3" length="0" type="audio/mpeg"/>
</item>""")
    xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel><title>The Rest Is History</title><itunes:image href="https://example.com/cover.jpg"/>
{''.join(items)}
</channel></rss>"""
    Path(out).write_text(xml, encoding="utf-8")


if __name__ == "__main__":
    import sys
    main(sys.argv[1])
