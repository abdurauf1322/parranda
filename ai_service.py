"""
UYCHI PARRANDA - Groq AI Service (Whisper STT + Llama 3.3 70B Analyst)
Handles Uzbek/Russian mixed voice transcription, structured farm action extraction,
and role-aware grounded farm analytics Q&A.
"""

import json
import os
from datetime import datetime
from config import Config
from models import (
    db, User, Branch, Attendance, Task, SlesarMilestoneModel,
    DailyFactoryReportModel, BranchInventoryItemModel,
    ChickenWeightRecordModel, PersonalNoteModel
)
from push_service import broadcast_push_notification


ANALYST_ROLES = {'direktor', 'ish_boshqaruvchi', 'statistikachi', 'veterinar', 'kadrlar'}


def _get_groq_client():
    api_key = Config.GROQ_API_KEY or os.getenv('GROQ_API_KEY')
    if not api_key:
        raise ValueError(
            "GROQ_API_KEY sozlanmagan. Railway Variables bo'limiga GROQ_API_KEY qo'shing."
        )
    try:
        from groq import Groq
    except ImportError as exc:
        raise ValueError("groq kutubxonasi o'rnatilmagan.") from exc
    return Groq(api_key=api_key)


def transcribe_audio_bytes(filename: str, audio_bytes: bytes) -> str:
    """Transcribes farm voice audio using Groq whisper-large-v3-turbo."""
    client = _get_groq_client()
    safe_name = filename or "voice_report.m4a"
    result = client.audio.transcriptions.create(
        file=(safe_name, audio_bytes),
        model="whisper-large-v3-turbo",
        response_format="text",
        prompt="Uychi Parranda fermasi, tuxum, yem, slesar, veterinar, bino, qop, kg, topshiriq.",
    )
    if isinstance(result, str):
        return result.strip()
    return getattr(result, "text", str(result)).strip()


def extract_voice_action(transcript: str, role: str) -> dict:
    """
    Uses Llama 3.3 70B (JSON mode) to convert spoken Uzbek/Russian farm speech
    into a structured, role-appropriate farm action.
    """
    client = _get_groq_client()

    system_prompt = (
        "Siz 'Uychi Parranda' parrandachilik fabrikasining AI yordamchisisiz. "
        "Xodimning ovozli matnini tahlil qilib, faqat JSON formatida qaytaring.\n"
        f"Xodimning roli: {role}\n\n"
        "Mumkin bo'lgan actionType qiymatlari:\n"
        "- 'complete_milestone': agar xodim navbatdagi bosqichni/ishni bajarganini aytsa (slesar, veterinar, elektrik, haydovchi_tuxum, haydovchi_yem, qorovul, oshpaz, tozalik).\n"
        "- 'daily_report': agar tuxum soni, yem sarfi (kg), nobudlik yoki bino harorati haqida hisobot aytsa (slesar, statistikachi, ish_boshqaruvchi, veterinar).\n"
        "- 'create_task': agar direktor yoki ish_boshqaruvchi boshqa rolga topshiriq bersa (assignedToRole: slesar|veterinar|elektrik|haydovchi_tuxum|haydovchi_yem|qorovul|oshpaz|tozalik).\n"
        "- 'weight_record': agar qushlar vazni (gramm) haqida aytsa (veterinar, statistikachi).\n"
        "- 'inventory_update': agar ombor mahsuloti/yem/dori qo'shish yoki sarfi haqida aytsa.\n"
        "- 'personal_note': boshqa umumiy eslatma/patrul/oshxona yozuvi bo'lsa.\n\n"
        "JSON strukturasi:\n"
        "{\n"
        '  "actionType": "...",\n'
        '  "summaryUz": "Qisqa va tushunarli o\'zbekcha xulosa",\n'
        '  "payload": {\n'
        '    "building": "1-Bino",\n'
        '    "eggsCollectedTotal": 0,\n'
        '    "feedConsumedKg": 0,\n'
        '    "mortalityCount": 0,\n'
        '    "avgTemperature": 22,\n'
        '    "avgWeightGrams": 0,\n'
        '    "title": "",\n'
        '    "description": "",\n'
        '    "assignedToRole": "slesar",\n'
        '    "itemName": "",\n'
        '    "quantity": 0,\n'
        '    "unit": "kg",\n'
        '    "notes": ""\n'
        "  }\n"
        "}"
    )

    completion = client.chat.completions.create(
        model="llama-3.3-70b-versatile",
        temperature=0.1,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": f"Ovozli matn: {transcript}"},
        ],
    )
    raw = completion.choices[0].message.content or "{}"
    parsed = json.loads(raw)
    return {
        "actionType": parsed.get("actionType", "personal_note"),
        "summaryUz": parsed.get("summaryUz") or transcript,
        "payload": parsed.get("payload") or {},
    }


def execute_voice_action(app, user_id: int, role: str, user_name: str, action_data: dict) -> dict:
    """Executes the extracted/confirmed voice action against the database."""
    action_type = action_data.get("actionType", "personal_note")
    payload = action_data.get("payload") or {}
    notes = payload.get("notes") or action_data.get("summaryUz") or ""

    if action_type == "complete_milestone":
        m = (
            SlesarMilestoneModel.query.filter(
                (SlesarMilestoneModel.role == role)
                | ((SlesarMilestoneModel.role.is_(None)) & (role == "slesar")),
                SlesarMilestoneModel.status != "bajarildi",
            )
            .order_by(SlesarMilestoneModel.time.asc())
            .first()
        )
        if m:
            m.status = "bajarildi"
            m.completed_at = datetime.now().strftime("%H:%M:%S")
            m.notes = notes[:250] if notes else "Ovozli hisobot orqali bajarildi"
            db.session.commit()
            return {"savedType": "milestone", "message": f"Bosqich bajarildi: {m.time} — {m.title}"}
        action_type = "personal_note"

    if action_type == "create_task" and role in ("direktor", "ish_boshqaruvchi"):
        target_role = payload.get("assignedToRole") or "slesar"
        task = Task(
            title=(payload.get("title") or action_data.get("summaryUz") or "Ovozli topshiriq")[:250],
            description=payload.get("description") or notes,
            assigned_by_name=user_name,
            assigned_by_role=role,
            assigned_to_role=target_role,
            assigned_to_name=target_role,
            building=payload.get("building") or "1-Bino",
            priority="yuqori",
            due_time=datetime.now().strftime("%H:%M"),
        )
        db.session.add(task)
        db.session.commit()
        try:
            broadcast_push_notification(
                app,
                payload_dict={
                    "title": f"🎙 Yangi topshiriq: {task.title}",
                    "body": f"{user_name} ovozli topshiriq yubordi",
                    "url": "/tasks",
                },
                role=target_role,
            )
        except Exception:
            pass
        return {"savedType": "task", "message": f"Topshiriq yaratildi ({target_role}): {task.title}"}

    if action_type == "daily_report":
        temp = float(payload.get("avgTemperature") or 22.0)
        temp = max(5.0, min(50.0, temp))
        report = DailyFactoryReportModel(
            date=datetime.now().strftime("%Y-%m-%d"),
            building=payload.get("building") or "1-Bino",
            birds_count=0,
            eggs_collected_total=int(payload.get("eggsCollectedTotal") or 0),
            mortality_count=max(0, int(payload.get("mortalityCount") or 0)),
            feed_consumed_kg=max(0.0, float(payload.get("feedConsumedKg") or 0.0)),
            avg_temperature=temp,
            humidity_percent=60.0,
            submitted_by_name=user_name,
            submitted_at=datetime.now().strftime("%H:%M:%S"),
            notes=notes,
        )
        db.session.add(report)
        db.session.commit()
        return {"savedType": "daily_report", "message": f"Kunlik hisobot saqlandi ({report.building})"}

    if action_type == "weight_record":
        avg_g = float(payload.get("avgWeightGrams") or 0)
        if avg_g > 0:
            rec = ChickenWeightRecordModel(
                branch_id="chortoq",
                building=payload.get("building") or "1-Bino",
                cage_number="Qafas-A1",
                bird_age_days=30,
                sample_size=10,
                avg_weight_grams=avg_g,
                target_weight_grams=1800,
                measured_by=user_name,
                measured_date=datetime.now().strftime("%Y-%m-%d"),
                notes=notes,
            )
            db.session.add(rec)
            db.session.commit()
            return {"savedType": "weight", "message": f"Vazn yozuvi saqlandi: {avg_g} g"}

    if action_type == "inventory_update" and payload.get("itemName"):
        inv = BranchInventoryItemModel(
            branch_id="chortoq",
            name=str(payload["itemName"])[:120],
            category="yem",
            quantity=float(payload.get("quantity") or 0),
            unit=str(payload.get("unit") or "kg")[:30],
            min_threshold=100.0,
            last_updated=datetime.now().strftime("%Y-%m-%d %H:%M"),
        )
        db.session.add(inv)
        db.session.commit()
        return {"savedType": "inventory", "message": f"Ombor yozuvi qo'shildi: {inv.name} ({inv.quantity} {inv.unit})"}

    # Fallback: PersonalNoteModel
    note = PersonalNoteModel(
        user_id=user_id,
        title="Ovozli hisobot",
        content=notes or action_data.get("summaryUz") or "Ovozli yozuv",
        category="ish",
        is_voice_memo=True,
    )
    db.session.add(note)
    db.session.commit()
    return {"savedType": "note", "message": "Ovozli eslatma saqlandi"}


def _build_grounded_context(role: str) -> str:
    today = datetime.now().strftime("%Y-%m-%d")

    if role in ANALYST_ROLES:
        users = User.query.all()
        att_today = Attendance.query.filter_by(date=today).all()
        checked_ids = {a.user_id for a in att_today}
        absent = [f"{u.full_name} ({u.role})" for u in users if u.id not in checked_ids]
        present = [f"{a.user_name} ({a.check_in_time})" for a in att_today]

        open_tasks = Task.query.filter(Task.status.notin_(["bajarildi", "tasdiqlandi"])).all()
        inv_items = BranchInventoryItemModel.query.all()
        low_inv = [
            f"{i.name}: {i.quantity} {i.unit} (min {i.min_threshold})"
            for i in inv_items
            if i.quantity <= (i.min_threshold or 0)
        ]
        all_inv = [f"{i.name} ({i.branch_id}): {i.quantity} {i.unit}" for i in inv_items[:12]]
        reports = DailyFactoryReportModel.query.order_by(DailyFactoryReportModel.id.desc()).limit(5).all()
        weights = ChickenWeightRecordModel.query.order_by(ChickenWeightRecordModel.id.desc()).limit(5).all()
        branches = Branch.query.all()

        return json.dumps(
            {
                "sana": today,
                "davomat_kelganlar": present,
                "davomat_kelmaganlar": absent,
                "faol_topshiriqlar": [
                    {"sarlavha": t.title, "rol": t.assigned_to_role, "muddat": t.due_time, "holat": t.status}
                    for t in open_tasks[:15]
                ],
                "kam_qolgan_zahira": low_inv,
                "ombor_zaxiralari": all_inv,
                "songgi_kunlik_hisobotlar": [
                    {
                        "sana": r.date,
                        "bino": r.building,
                        "tuxum": r.eggs_collected_total,
                        "yem_kg": r.feed_consumed_kg,
                        "nobud": r.mortality_count,
                        "harorat": r.avg_temperature,
                    }
                    for r in reports
                ],
                "songgi_vaznlar": [
                    {"bino": w.building, "ortacha_g": w.avg_weight_grams, "meyor_g": w.target_weight_grams}
                    for w in weights
                ],
                "filiallar": [
                    {"nomi": b.name, "qushlar": b.current_birds, "kunlik_tuxum_reja": b.daily_egg_target}
                    for b in branches
                ],
            },
            ensure_ascii=False,
        )

    # Scoped context for operational workers
    my_milestones = SlesarMilestoneModel.query.filter_by(role=role).order_by(SlesarMilestoneModel.time.asc()).all()
    my_tasks = Task.query.filter_by(assigned_to_role=role).order_by(Task.id.desc()).limit(10).all()
    return json.dumps(
        {
            "sana": today,
            "sizning_rolingiz": role,
            "kunlik_grafik": [
                {"vaqt": m.time, "nomi": m.title, "holat": m.status} for m in my_milestones
            ],
            "sizning_topshiriqlaringiz": [
                {"sarlavha": t.title, "muddat": t.due_time, "holat": t.status} for t in my_tasks
            ],
        },
        ensure_ascii=False,
    )


def ask_farm_ai_analyst(question: str, role: str, user_name: str) -> str:
    """Answers farm management or shift questions grounded in live DB data."""
    client = _get_groq_client()
    context_json = _build_grounded_context(role)

    system_prompt = (
        "Siz 'Uychi Parranda' fabrikasining AI Tahlilchisisiz. "
        "Faqat berilgan real ma'lumotlarga tayanib, aniq, qisqa va tushunarli o'zbek tilida javob bering. "
        "Ma'lumot yo'q bo'lsa, taxmin qilmang — bazada yo'qligini ayting.\n"
        f"Foydalanuvchi: {user_name} (Rol: {role})\n"
        f"Real baza ma'lumotlari (JSON): {context_json}"
    )

    completion = client.chat.completions.create(
        model="llama-3.3-70b-versatile",
        temperature=0.2,
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": question},
        ],
    )
    return (completion.choices[0].message.content or "Javob olinmadi.").strip()
