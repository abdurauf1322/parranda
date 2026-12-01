"""
UYCHI PARRANDA - Google Gemini AI Service (Audio + Text Analyst)
Uses google-genai (gemini-2.5-flash) for native Uzbek/Russian voice-to-action
extraction and grounded farm analytics Q&A, with optional OpenRouter text fallback.
"""

import json
import os
from datetime import datetime
import httpx
from config import Config
from models import (
    db, User, Branch, Attendance, Task, SlesarMilestoneModel,
    DailyFactoryReportModel, BranchInventoryItemModel,
    ChickenWeightRecordModel, PersonalNoteModel
)
from push_service import broadcast_push_notification


ANALYST_ROLES = {'direktor', 'ish_boshqaruvchi', 'statistikachi', 'veterinar', 'kadrlar'}

AUDIO_MIME_MAP = {
    '.m4a': 'audio/mp4',
    '.mp4': 'audio/mp4',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.webm': 'audio/webm',
}


def _get_gemini_client():
    api_key = Config.GEMINI_API_KEY or os.getenv('GEMINI_API_KEY')
    if not api_key:
        return None
    from google import genai
    return genai.Client(api_key=api_key)


def _guess_audio_mime(filename: str) -> str:
    ext = os.path.splitext((filename or '').lower())[1]
    return AUDIO_MIME_MAP.get(ext, 'audio/mp4')


def analyze_voice_audio(filename: str, audio_bytes: bytes, role: str) -> dict:
    """
    Sends audio directly to gemini-2.5-flash to transcribe Uzbek/Russian farm speech
    and extract a structured role-appropriate action in one step.
    """
    client = _get_gemini_client()
    if not client:
        raise ValueError(
            "GEMINI_API_KEY sozlanmagan. Railway Variables bo'limiga GEMINI_API_KEY qo'shing."
        )

    from google.genai import types

    mime_type = _guess_audio_mime(filename)
    prompt = (
        "Siz 'Uychi Parranda' parrandachilik fabrikasining AI yordamchisisiz. "
        "Audio yozuvni (o'zbek/rus tilida) aniq matnga o'giring va xodim roliga mos strukturali JSON qaytaring.\n"
        f"Xodimning roli: {role}\n\n"
        "Mumkin bo'lgan action_type qiymatlari:\n"
        "- 'complete_milestone': xodim navbatdagi bosqich/ishni bajarganini aytsa (slesar, veterinar, elektrik, haydovchi_tuxum, haydovchi_yem, qorovul, oshpaz, tozalik).\n"
        "- 'daily_report': tuxum soni, yem sarfi (kg), nobudlik yoki bino harorati haqida hisobot.\n"
        "- 'create_task': direktor yoki ish_boshqaruvchi boshqa rolga topshiriq bersa (assignedToRole: slesar|veterinar|elektrik|haydovchi_tuxum|haydovchi_yem|qorovul|oshpaz|tozalik).\n"
        "- 'weight_record': qushlar vazni (gramm) haqida.\n"
        "- 'inventory_update': ombor mahsuloti/yem/dori qo'shish yoki sarfi.\n"
        "- 'personal_note': boshqa umumiy eslatma, darvoza/patrul yoki oshxona yozuvi.\n\n"
        "Faqat quyidagi JSON formatida javob bering:\n"
        "{\n"
        '  "transcript": "Audio ichidagi aniq so\'zlar",\n'
        '  "action_type": "...",\n'
        '  "summary_uz": "Qisqa va tushunarli o\'zbekcha xulosa",\n'
        '  "data": {\n'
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

    response = client.models.generate_content(
        model="gemini-2.5-flash",
        contents=[
            types.Part.from_bytes(data=audio_bytes, mime_type=mime_type),
            prompt,
        ],
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            temperature=0.1,
        ),
    )

    raw = (response.text or "{}").strip()
    parsed = json.loads(raw)
    transcript = (parsed.get("transcript") or "").strip()
    action_type = parsed.get("action_type") or parsed.get("actionType") or "personal_note"
    summary_uz = parsed.get("summary_uz") or parsed.get("summaryUz") or transcript
    payload = parsed.get("data") or parsed.get("payload") or {}

    return {
        "transcript": transcript,
        "extracted": {
            "actionType": action_type,
            "summaryUz": summary_uz,
            "payload": payload,
        },
    }


def execute_voice_action(app, user_id: int, role: str, user_name: str, action_data: dict) -> dict:
    """Executes the extracted/confirmed voice action against the database."""
    action_type = action_data.get("actionType") or action_data.get("action_type") or "personal_note"
    payload = action_data.get("payload") or action_data.get("data") or {}
    notes = payload.get("notes") or action_data.get("summaryUz") or action_data.get("summary_uz") or ""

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
                    "title": f"Yangi topshiriq: {task.title}",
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
    """Answers farm management or shift questions grounded in live DB data using Gemini (with OpenRouter fallback)."""
    context_json = _build_grounded_context(role)
    system_prompt = (
        "Siz 'Uychi Parranda' fabrikasining AI Tahlilchisisiz. "
        "Faqat berilgan real ma'lumotlarga tayanib, aniq, qisqa va tushunarli o'zbek tilida javob bering. "
        "Ma'lumot yo'q bo'lsa, taxmin qilmang — bazada yo'qligini ayting.\n"
        f"Foydalanuvchi: {user_name} (Rol: {role})\n"
        f"Real baza ma'lumotlari (JSON): {context_json}"
    )

    client = _get_gemini_client()
    if client:
        from google.genai import types
        response = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=f"{system_prompt}\n\nSavol: {question}",
            config=types.GenerateContentConfig(temperature=0.2),
        )
        return (response.text or "Javob olinmadi.").strip()

    openrouter_key = Config.OPENROUTER_API_KEY or os.getenv('OPENROUTER_API_KEY')
    if openrouter_key:
        resp = httpx.post(
            "https://openrouter.ai/api/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {openrouter_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": "google/gemini-2.5-flash",
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": question},
                ],
                "temperature": 0.2,
            },
            timeout=25.0,
        )
        resp.raise_for_status()
        data = resp.json()
        return (data["choices"][0]["message"]["content"] or "Javob olinmadi.").strip()

    raise ValueError(
        "GEMINI_API_KEY sozlanmagan. Railway Variables bo'limiga GEMINI_API_KEY qo'shing."
    )
