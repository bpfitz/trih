import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "scripts"))
sys.path.insert(0, str(HERE))

import build_feed as bf  # noqa: E402
import make_fixture  # noqa: E402


def test_parse_title_variants():
    t = bf.parse_title("725. The Death of Captain Cook: At World's End (Part 1)")
    assert (t["number"], t["series"], t["subtitle"], t["part"]) == (725, "The Death of Captain Cook", "At World's End", 1)
    t = bf.parse_title("137. 1922: The Birth of the Modern World Part 2")
    assert (t["number"], t["series"], t["part"]) == (137, "1922", 2)
    t = bf.parse_title("124. World Cup of Kings and Queens part 2")
    assert (t["series"], t["subtitle"], t["part"]) == ("World Cup of Kings and Queens", "", 2)
    t = bf.parse_title("12 Days: Port wine and Darwin sets sail")
    assert t["number"] is None and t["series"] == "12 Days"
    t = bf.parse_title("200. Something (Part II)")
    assert t["part"] == 2
    t = bf.parse_title("132. A Christmas Carol ")
    assert t["series"] == "A Christmas Carol" and t["part"] is None
    # "Party" must not be read as a part marker
    assert bf.parse_title("50. The Tea Party")["part"] is None


def test_duration():
    assert bf.parse_duration("4722") == 4722
    assert bf.parse_duration("1:02:03") == 3723
    assert bf.parse_duration("45:10") == 2710
    assert bf.parse_duration(None) is None


def test_full_build():
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "feed.xml"
        make_fixture.main(str(p))
        data = bf.build(p.read_bytes())
    eps = {e["title"]: e for e in data["episodes"]}
    series = {s["name"]: s for s in data["series"]}

    assert len(data["episodes"]) == len(make_fixture.ITEMS)
    # renamed parts are joined; a following unrelated Part 1 is not
    assert [eps_by_id(data, i)["n"] for i in series["Medieval Treason"]["eps"]] == [248, 249]
    assert [eps_by_id(data, i)["n"] for i in series["The Rise of the Nazis"]["eps"]] == [295, 296, 297]
    assert [eps_by_id(data, i)["n"] for i in series["Alfred the Great"]["eps"]] == [250, 251]
    assert eps["252. The World Cup: British Imperialism (Part 1)"]["series"] is None

    assert set(series) == {
        "Medieval Treason", "The Rise of the Nazis", "Alfred the Great",
        "World Cup of Kings and Queens", "12 Days", "Crossing the Rubicon", "1922",
        "The Terror", "King Arthur", "The Suez Crisis", "The Charge of the Light Brigade",
        "The Death of Captain Cook",
    }
    assert len(series["King Arthur"]["eps"]) == 4
    assert len(series["12 Days"]["eps"]) == 3
    # parts inferred for un-numbered two-parters, in release order
    rub = series["Crossing the Rubicon"]
    assert [eps_by_id(data, i)["part"] for i in rub["eps"]] == [1, 2]
    # standalone episodes have no series
    assert eps["128. Rasputin"]["series"] is None
    assert eps["131. Burgundy: Europe's forgotten superpower"]["series"] is None
    # number falls back correctly, descriptions are cleaned of promo copy
    assert eps["124. World Cup of Kings and Queens part 2"]["n"] == 124
    d = eps["128. Rasputin"]["desc"]
    assert "Tom and Dominic" in d and "LIVE" not in d and "ad choices" not in d
    # newest first
    assert data["episodes"][0]["n"] == 726


def test_overrides():
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "feed.xml"
        make_fixture.main(str(p))
        data = bf.build(p.read_bytes(), {
            "series_by_episode_number": {"128": "Rasputin & Burgundy", "131": "Rasputin & Burgundy"},
            "never_group": ["12 Days"],
        })
    names = {s["name"] for s in data["series"]}
    assert "Rasputin & Burgundy" in names and "12 Days" not in names


def eps_by_id(data, i):
    return next(e for e in data["episodes"] if e["id"] == i)


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
