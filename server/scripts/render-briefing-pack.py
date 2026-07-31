import html
import json
import sys
from datetime import datetime

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    KeepTogether,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)


input_path, output_path = sys.argv[1], sys.argv[2]
with open(input_path, "r", encoding="utf-8") as source:
    pack = json.load(source)

styles = getSampleStyleSheet()
navy = colors.HexColor("#173B35")
green = colors.HexColor("#176B55")
soft_green = colors.HexColor("#EAF4EF")
amber = colors.HexColor("#A6530A")
soft_amber = colors.HexColor("#FFF4E5")
muted = colors.HexColor("#53645E")
border = colors.HexColor("#CBD8D2")

styles.add(
    ParagraphStyle(
        name="PackTitle",
        parent=styles["Title"],
        fontName="Helvetica-Bold",
        fontSize=23,
        leading=28,
        textColor=navy,
        spaceAfter=8,
    )
)
styles.add(
    ParagraphStyle(
        name="Section",
        parent=styles["Heading2"],
        fontName="Helvetica-Bold",
        fontSize=14,
        leading=18,
        textColor=navy,
        spaceBefore=12,
        spaceAfter=7,
    )
)
styles.add(
    ParagraphStyle(
        name="BodyCare",
        parent=styles["BodyText"],
        fontName="Helvetica",
        fontSize=9.5,
        leading=14,
        textColor=navy,
        spaceAfter=5,
    )
)
styles.add(
    ParagraphStyle(
        name="Citation",
        parent=styles["BodyText"],
        fontName="Helvetica",
        fontSize=7.3,
        leading=10,
        textColor=muted,
        spaceAfter=6,
    )
)
styles.add(
    ParagraphStyle(
        name="Notice",
        parent=styles["BodyText"],
        fontName="Helvetica-Bold",
        fontSize=9,
        leading=13,
        textColor=amber,
        borderColor=colors.HexColor("#E4B56E"),
        borderWidth=0.8,
        borderPadding=8,
        backColor=soft_amber,
        spaceAfter=10,
    )
)
styles.add(
    ParagraphStyle(
        name="Footer",
        parent=styles["BodyText"],
        fontName="Helvetica",
        fontSize=7.5,
        leading=9,
        textColor=muted,
        alignment=TA_CENTER,
    )
)


def safe(value):
    return html.escape(str(value or ""))


def display_datetime(value):
    if not value:
        return "not scheduled"
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        hour = parsed.strftime("%I").lstrip("0") or "12"
        minute = parsed.strftime("%M")
        meridiem = parsed.strftime("%p").lower()
        time_text = f"{hour}:{minute} {meridiem}"
        zone_text = " UTC" if parsed.utcoffset() is not None else ""
        return f"{parsed.day} {parsed.strftime('%B %Y')}, {time_text}{zone_text}"
    except ValueError:
        return str(value)


def discipline_label(value):
    labels = {
        "registered_nurse": "Registered nursing",
        "general_practice": "General practice",
        "dietetics": "Dietetics",
        "physiotherapy": "Physiotherapy",
        "pharmacy": "Pharmacy",
        "coordinator": "Coordinator",
        None: "Patient or caregiver",
    }
    return labels.get(value, str(value).replace("_", " ").title())


def citation_text(citations):
    labels = []
    for item in citations:
        if item.get("sourceType", "capture") == "conference":
            labels.append(
                f"Conference {item.get('conferenceId')} / Outcome {item.get('conferenceItemId')}"
            )
        elif item.get("claimId"):
            labels.append(
                f"Capture {item.get('documentId')} / Claim {item.get('claimId')}"
            )
        else:
            labels.append(f"Capture {item.get('documentId')}")
    return " | ".join(labels)


def add_items(story, items, empty_text="No confirmed item recorded."):
    if not items:
        story.append(Paragraph(empty_text, styles["BodyCare"]))
        return
    for item in items:
        story.append(
            KeepTogether(
                [
                    Paragraph(f"- {safe(item['text'])}", styles["BodyCare"]),
                    Paragraph(safe(citation_text(item["citations"])), styles["Citation"]),
                ]
            )
        )


def footer(canvas, document):
    canvas.saveState()
    canvas.setStrokeColor(border)
    canvas.line(18 * mm, 14 * mm, 192 * mm, 14 * mm)
    canvas.setFillColor(muted)
    canvas.setFont("Helvetica", 7.5)
    canvas.drawString(18 * mm, 9 * mm, "Care Circle Translator - synthetic demo data only")
    canvas.drawRightString(192 * mm, 9 * mm, f"Page {document.page}")
    canvas.restoreState()


document = SimpleDocTemplate(
    output_path,
    pagesize=A4,
    leftMargin=18 * mm,
    rightMargin=18 * mm,
    topMargin=17 * mm,
    bottomMargin=20 * mm,
    title=f"Care conference briefing - {pack['resident']['displayName']}",
    author="Care Circle Translator",
)
story = []
story.append(Paragraph("CARE CONFERENCE BRIEFING", styles["PackTitle"]))
story.append(
    Paragraph(
        f"<b>{safe(pack['resident']['displayName'])}</b> - "
        f"{safe(pack['resident']['roomLabel'])}",
        styles["BodyCare"],
    )
)
story.append(
    Paragraph(
        f"Generated {safe(display_datetime(pack['generatedAt']))} | "
        f"Next conference {safe(display_datetime(pack['resident'].get('nextConferenceAt')))}",
        styles["Citation"],
    )
)
story.append(Paragraph(safe(pack["summaryNotice"]), styles["Notice"]))

story.append(Paragraph("Changes since the previous conference", styles["Section"]))
story.append(Paragraph(safe(pack["changesSincePreviousConference"]["sinceLabel"]), styles["Citation"]))
add_items(story, pack["changesSincePreviousConference"]["items"])

story.append(Paragraph("Discipline summaries", styles["Section"]))
for section in pack["disciplineSections"]:
    story.append(
        Paragraph(discipline_label(section.get("discipline")), styles["BodyCare"])
    )
    add_items(story, section["items"])

story.append(Paragraph("Documented medicines", styles["Section"]))
add_items(story, pack["documentedMedicines"], "No medicine claim is recorded.")

story.append(Paragraph("Open contradictions and missing follow-ups", styles["Section"]))
if not pack["openSignals"]:
    story.append(Paragraph("No open rule-based signal is recorded.", styles["BodyCare"]))
for signal in pack["openSignals"]:
    source_citations = [
        {"documentId": item["documentId"], "claimId": item["claimId"]}
        for item in signal["evidence"]
    ]
    story.append(
        KeepTogether(
            [
                Paragraph(f"<b>{safe(signal['headline'])}</b>", styles["BodyCare"]),
                Paragraph(safe(signal["explanation"]), styles["BodyCare"]),
                Paragraph(safe(citation_text(source_citations)), styles["Citation"]),
            ]
        )
    )

story.append(Paragraph("Overdue and upcoming actions", styles["Section"]))
add_items(story, pack["overdueAndUpcomingActions"], "No unconflicted action is recorded.")

story.append(Paragraph("Previous conference decisions", styles["Section"]))
add_items(
    story,
    pack.get("previousConferenceDecisions", []),
    "No previous confirmed conference decision is recorded.",
)

story.append(Paragraph("Unfinished conference actions", styles["Section"]))
add_items(
    story,
    pack.get("unfinishedConferenceActions", []),
    "No unfinished confirmed conference action is recorded.",
)

story.append(Paragraph("Questions requiring team confirmation", styles["Section"]))
add_items(story, pack["questionsForTeam"], "No open signal question is recorded.")

story.append(Spacer(1, 4 * mm))
story.append(Paragraph("Source appendix", styles["PackTitle"]))
source_rows = [["Capture ID", "Source", "Discipline", "Date recorded"]]
for source in pack["sources"]:
    source_rows.append(
        [
            Paragraph(safe(source["documentId"]), styles["Citation"]),
            Paragraph(
                safe(source["filename"])
                + (
                    f"<br/><font color='#53645E'>{safe(source.get('providerAsWritten'))}</font>"
                    if source.get("providerAsWritten")
                    else ""
                ),
                styles["BodyCare"],
            ),
            Paragraph(discipline_label(source.get("discipline")), styles["BodyCare"]),
            Paragraph(
                safe(source.get("documentDateAsWritten") or source["confirmedAt"]),
                styles["BodyCare"],
            ),
        ]
    )
source_table = Table(source_rows, colWidths=[49 * mm, 53 * mm, 35 * mm, 37 * mm], repeatRows=1)
source_table.setStyle(
    TableStyle(
        [
            ("BACKGROUND", (0, 0), (-1, 0), green),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, 0), 8),
            ("GRID", (0, 0), (-1, -1), 0.5, border),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("BACKGROUND", (0, 1), (-1, -1), soft_green),
            ("LEFTPADDING", (0, 0), (-1, -1), 6),
            ("RIGHTPADDING", (0, 0), (-1, -1), 6),
            ("TOPPADDING", (0, 0), (-1, -1), 6),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ]
    )
)
story.append(source_table)
story.append(Spacer(1, 8 * mm))
story.append(
    Paragraph(
        "Every briefing item above cites a confirmed capture or structured claim. "
        "Draft captures are excluded.",
        styles["Notice"],
    )
)

document.build(story, onFirstPage=footer, onLaterPages=footer)
