"""Parsing the IPL 2026 auction tables (a trimmed copy of the page's markup)."""

from gully_pipeline.auction_wiki import parse

PAGE = """
{| class="wikitable plainrowheaders"
|+ style="background:#{{IPL Team colors 1|kkr}}" | [[Kolkata Knight Riders|<span style="color:{{IPL Team colors 2|kkr}}">Kolkata Knight Riders</span>]]
|-
! scope="col" | No.
! scope="col" | Player
! scope="col" | Nationality
! scope="col" | Salary
|-
| 1
! scope="row" | {{sortname|Rinku|Singh}}
| {{cr|IND}} || {{INRConvert|13|c|lk=on}}
|-
| 2
! scope="row" | {{sortname|Anukul|Roy}}
| {{cr|IND}} || {{INRConvert|40|l|lk=on}}
|}

{| class="wikitable sortable plainrowheaders defaultcenter col2left col3left" style="font-size:85%;"
|+ Set 1: capped batters (BA1)
! scope="col" | No.
! scope="col" | Name
! scope="col" | Country
! scope="col" | No. of IPL matches
! scope="col" | Base price<br>({{INR|link=yes}}{{nbsp}}[[lakh]]s)
! scope="col" | 2026 IPL team
! scope="col" | Auctioned price<br>({{INR|link=yes}}{{nbsp}}[[lakh]]s)
! scope="col" | 2025 IPL team
|-
| 5
! scope="row" | {{sortname|David|Miller|dab=South African cricketer}}
| {{cr|SA}} || 141 || 200 || [[Delhi Capitals]] || 200 || [[Lucknow Super Giants]]
|-
| 3
! scope="row" | {{sortname|Cameron|Green}}
| {{cr|AUS}} || 29 || 200 || [[Kolkata Knight Riders]] || 2520 || {{N/A}}
|}

{| class="wikitable"
|+ Accelerated round
! scope="col" | No.
|-
| 81
! scope="row" | {{sortname|Ben|Dwarshuis}}
| {{cr|AUS}} || All-rounder || {{N/A}} || Capped || 100 || [[Punjab Kings]] || 440 || {{N/A}}
|}
"""


def test_parse_retentions_sets_and_accelerated_round():
    retained, sold = parse(PAGE)
    assert retained == [
        {"team": "KKR", "name": "Rinku Singh", "article": "Rinku Singh", "country": "India", "salary_lakh": 1300},
        {"team": "KKR", "name": "Anukul Roy", "article": "Anukul Roy", "country": "India", "salary_lakh": 40},
    ]
    assert [s["no"] for s in sold] == [3, 5, 81]                    # registration order
    green, miller, dwarshuis = sold
    assert green == {"no": 3, "set": "BA1", "name": "Cameron Green", "article": "Cameron Green",
                     "country": "Australia", "role": "BAT", "capped": True, "base_lakh": 200,
                     "team": "KKR", "price_lakh": 2520, "prev_team": None}
    assert miller["article"] == "David Miller (South African cricketer)" and miller["prev_team"] == "LSG"
    assert dwarshuis["set"] == "ACC" and dwarshuis["role"] == "AR" and dwarshuis["price_lakh"] == 440


MARQUEE = """
{| class="wikitable sortable plainrowheaders"
|+ Set 1: marquee players (M1)
! scope="col" | No.
! scope="col" | Name
! scope="col" | Country
! scope="col" | Role
! scope="col" | No. of IPL matches
! scope="col" | Category
! scope="col" | Base price
! scope="col" | 2025 IPL team
! scope="col" | Auctioned price
! scope="col" | 2024 IPL team
|-
| 3*
! scope="row" | {{sortname|Rishabh|Pant}}
| {{cr|IND}} || Batter || 111 || Capped || 200 || [[Lucknow Super Giants]] || 2700 || [[Delhi Capitals]]
|}
"""

PAGE_2024 = """
{| class="wikitable"
! S.No.
! Set No.
! Set
! Name
! Country
! Playing Role
! IPL Matches
! Capped / Uncapped / Associate
! Base Price
! [[2024 Indian Premier League|IPL 2024]] Team
! Auctioned Price
! [[2023 Indian Premier League|IPL 2023]] Team
! Previous IPL Team(s)
|-
| 2
| 1
| BA1
| [[Travis Head]]
| {{cricon|AUS}}
| Batsman
| 10
| Capped
| 200
| [[Sunrisers Hyderabad]]
| 680
| {{N/a}}
| [[Royal Challengers Bengaluru]]
|-
| 78
| {{ref label|rounding|ACC-1|ACC}}
| [[Sherfane Rutherford]]
| {{cr|WIN}}
| Batsman
| 10
| Capped
| 150
| [[Kolkata Knight Riders]]
| 150
| {{N/a}}
| [[Delhi Capitals]]
|}
"""


def test_marquee_sets_list_the_role_and_lot_numbers_may_carry_a_footnote_mark():
    _, sold = parse(MARQUEE)
    assert [(s["no"], s["set"], s["role"], s["price_lakh"], s["team"]) for s in sold] == [(3, "M1", "BAT", 2700, "LSG")]


def test_parse_2024_table_including_accelerated_rows_without_a_set_number():
    from gully_pipeline.auction_wiki import parse_2024
    sold = parse_2024(PAGE_2024)
    assert [(s["no"], s["set"], s["name"], s["role"], s["base_lakh"], s["price_lakh"], s["team"]) for s in sold] == [
        (2, "BA1", "Travis Head", "BAT", 200, 680, "SRH"),
        (78, "ACC", "Sherfane Rutherford", "BAT", 150, 150, "KKR"),
    ]


def test_a_retained_player_may_be_a_plain_link():
    page = PAGE.replace("{{sortname|Anukul|Roy}}", "[[Jack Edwards (cricketer, born 2000)|Jack Edwards]]")
    retained, _ = parse(page)
    assert ("Jack Edwards", "Jack Edwards (cricketer, born 2000)") in {(r["name"], r["article"]) for r in retained}


def test_corrections_apply_and_stop_when_the_page_has_changed():
    import pytest
    from gully_pipeline.auction_wiki import correct
    page = [{"no": n, "name": x, "team": "MI", "price_lakh": 30} for n, x in
            enumerate(["Siddharth Joon", "Nahid Rana", "Richard Gleeson", "Rahul Kumar"])]
    fixed = {r["name"]: r for r in correct(2027, page)}
    assert (fixed["Siddharth Joon"]["team"], fixed["Siddharth Joon"]["price_lakh"]) == ("LSG", 1975)
    assert fixed["Rahul Kumar"]["team"] == "MI" and fixed["Yash Rathod"]["team"] == "GT"
    assert correct(2026, page) == page
    with pytest.raises(ValueError, match="Nahid Rana"):
        correct(2027, page[:1] + page[2:])
