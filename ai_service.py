"""
UYCHI PARRANDA - Google Gemini AI Service (Audio + Full-Project Text Analyst)
Uses Gemini REST with fast model fallback and a comprehensive, typo-tolerant
PostgreSQL & project-knowledge fallback covering all 12 roles and modules.
"""

import base64
import difflib
import json
import os
import re
from datetime import datetime
import httpx
from config import Config
from models import (
    db, User, Branch, Attendance, Task, SlesarMilestoneModel,
    DailyFactoryReportModel, BranchInventoryItemModel,
    ChickenWeightRecordModel, PersonalNoteModel,
    ChatMessageModel, PhotoReportModel
)
from push_service import broadcast_push_notification


ANALYST_ROLES = {'direktor', 'ish_boshqaruvchi', 'statistikachi', 'veterinar', 'kadrlar'}
GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-flash-latest']

AUDIO_MIME_MAP = {
    '.m4a': 'audio/mp4',
    '.mp4': 'audio/mp4',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.webm': 'audio/webm',
}

APP_GUIDE_UZ = (
    "Ilova qo‘llanmasi:\n"
    "• Davomat: Asosiy ekrandagi 'Davomat belgilash' yoki Ko‘proq -> 'Keldim ✓' tugmasi orqali belgilanadi.\n"
    "• Foto-hisobot: Ko‘proq -> Kamera (jonli surat) yoki Galereya orqali yuklanadi va 'FOTO-HISOBOTLAR GALEREYASI' ga tushadi.\n"
    "• Ovozli hisobot: Asosiy ekrandagi yashil 'Ovozli Hisobot' tugmasini bosib gapirasiz.\n"
    "• Kunlik hisobot (tuxum/yem/harorat): Asosiy ekrandagi 'Kunlik Hisobot' tugmasidan yuboriladi.\n"
    "• Parolni o‘zgartirish: Ko‘proq -> 'Parolni o‘zgartirish' tugmasi orqali.\n"
    "• 3-daqiqalik signal: Har bir ish bosqichidan 3 daqiqa oldin avtomatik ogohlantirish chalinadi."
)


def _guess_audio_mime(filename: str) -> str:
    ext = os.path.splitext((filename or '').lower())[1]
    return AUDIO_MIME_MAP.get(ext, 'audio/mp4')


def _call_gemini_rest(parts: list, temperature: float = 0.2, json_mode: bool = False) -> str:
    api_key = Config.GEMINI_API_KEY or os.getenv('GEMINI_API_KEY')
    if not api_key:
        raise ValueError(
            "GEMINI_API_KEY sozlanmagan. Railway Variables bo'limiga GEMINI_API_KEY qo'shing."
        )

    gen_config: dict = {"temperature": temperature}
    if json_mode:
        gen_config["responseMimeType"] = "application/json"

    last_err = None
    for model in GEMINI_MODELS:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
        try:
            resp = httpx.post(
                url,
                json={"contents": [{"parts": parts}], "generationConfig": gen_config},
                timeout=8.0,
            )
            if resp.status_code == 200:
                data = resp.json()
                cands = data.get("candidates") or []
                if cands:
                    text_parts = cands[0].get("content", {}).get("parts", [])
                    text = "".join(p.get("text", "") for p in text_parts).strip()
                    if text:
                        return text
            last_err = f"{model}: HTTP {resp.status_code}"
        except Exception as exc:
            last_err = f"{model}: {type(exc).__name__}"

    raise RuntimeError(last_err or "Gemini API javob bermadi")


def analyze_voice_audio(filename: str, audio_bytes: bytes, role: str) -> dict:
    """Sends audio to Gemini Flash to transcribe Uzbek/Russian speech and extract role action."""
    mime_type = _guess_audio_mime(filename)
    b64_audio = base64.b64encode(audio_bytes).decode('ascii')

    prompt = (
        "Siz 'Uychi Parranda' parrandachilik fabrikasining AI yordamchisisiz. "
        "Audio yozuvni (o'zbek/rus tilida) aniq matnga o'giring va xodim roliga mos strukturali JSON qaytaring.\n"
        f"Xodimning roli: {role}\n\n"
        "Mumkin bo'lgan action_type qiymatlari:\n"
        "- 'complete_milestone': xodim navbatdagi bosqich/ishni bajarganini aytsa.\n"
        "- 'daily_report': tuxum soni, yem sarfi (kg), nobudlik yoki bino harorati haqida hisobot.\n"
        "- 'create_task': direktor yoki ish_boshqaruvchi boshqa rolga topshiriq bersa.\n"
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

    raw = _call_gemini_rest(
        parts=[
            {"inlineData": {"mimeType": mime_type, "data": b64_audio}},
            {"text": prompt},
        ],
        temperature=0.1,
        json_mode=True,
    )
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


def _build_grounded_context_dict(role: str, user_id: int = 1) -> dict:
    today = datetime.now().strftime("%Y-%m-%d")
    my_notes = PersonalNoteModel.query.filter_by(user_id=user_id).order_by(PersonalNoteModel.id.desc()).limit(5).all()
    chat_msgs = ChatMessageModel.query.order_by(ChatMessageModel.id.desc()).limit(6).all()

    if role in ANALYST_ROLES:
        users = User.query.all()
        att_today = Attendance.query.filter_by(date=today).all()
        checked_ids = {a.user_id for a in att_today}
        absent = [f"{u.full_name} ({u.role})" for u in users if u.id not in checked_ids]
        present = [f"{a.user_name} ({a.check_in_time})" for a in att_today]

        open_tasks = Task.query.filter(Task.status.notin_(["bajarildi", "tasdiqlandi"])).all()
        done_tasks = Task.query.filter(Task.status.in_(["bajarildi", "tasdiqlandi"])).all()
        inv_items = BranchInventoryItemModel.query.all()
        low_inv = [
            f"{i.name}: {i.quantity} {i.unit} (min {i.min_threshold})"
            for i in inv_items
            if i.quantity <= (i.min_threshold or 0)
        ]
        all_inv = [f"{i.name} ({i.branch_id}): {i.quantity} {i.unit}" for i in inv_items[:15]]
        reports = DailyFactoryReportModel.query.order_by(DailyFactoryReportModel.id.desc()).limit(5).all()
        weights = ChickenWeightRecordModel.query.order_by(ChickenWeightRecordModel.id.desc()).limit(5).all()
        branches = Branch.query.all()
        photos = PhotoReportModel.query.order_by(PhotoReportModel.id.desc()).limit(5).all()
        all_milestones = SlesarMilestoneModel.query.order_by(SlesarMilestoneModel.time.asc()).all()

        return {
            "sana": today,
            "xodimlar": [
                {"ism": u.full_name, "rol": u.role, "telefon": u.phone, "filial": u.branch_id}
                for u in users
            ],
            "davomat_kelganlar": present,
            "davomat_kelmaganlar": absent,
            "faol_topshiriqlar": [
                {"sarlavha": t.title, "rol": t.assigned_to_role, "muddat": t.due_time, "holat": t.status}
                for t in open_tasks[:15]
            ],
            "bajarilgan_topshiriqlar_soni": len(done_tasks),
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
                {
                    "nomi": b.name,
                    "manzil": b.location,
                    "sigim": b.bird_capacity,
                    "qushlar": b.current_birds,
                    "kunlik_tuxum_reja": b.daily_egg_target,
                    "rahbar": b.manager_name,
                }
                for b in branches
            ],
            "jadvallar": [
                {"rol": m.role or "slesar", "vaqt": m.time, "nomi": m.title, "holat": m.status}
                for m in all_milestones[:40]
            ],
            "songgi_chat": [
                {"kim": c.sender_name, "matn": c.message, "elon": c.is_announcement, "vaqt": c.timestamp}
                for c in chat_msgs
            ],
            "foto_hisobotlar": [
                {"kim": p.uploader_name, "rol": p.uploader_role, "sarlavha": p.title, "vaqt": p.timestamp}
                for p in photos
            ],
            "shaxsiy_zametkalar": [n.content for n in my_notes],
        }

    my_milestones = SlesarMilestoneModel.query.filter_by(role=role).order_by(SlesarMilestoneModel.time.asc()).all()
    my_tasks = Task.query.filter_by(assigned_to_role=role).order_by(Task.id.desc()).limit(10).all()
    my_photos = PhotoReportModel.query.filter_by(uploader_role=role).order_by(PhotoReportModel.id.desc()).limit(5).all()
    return {
        "sana": today,
        "sizning_rolingiz": role,
        "kunlik_grafik": [
            {"vaqt": m.time, "nomi": m.title, "holat": m.status} for m in my_milestones
        ],
        "sizning_topshiriqlaringiz": [
            {"sarlavha": t.title, "muddat": t.due_time, "holat": t.status} for t in my_tasks
        ],
        "songgi_chat": [
            {"kim": c.sender_name, "matn": c.message, "elon": c.is_announcement} for c in chat_msgs
        ],
        "foto_hisobotlar": [
            {"sarlavha": p.title, "vaqt": p.timestamp} for p in my_photos
        ],
        "shaxsiy_zametkalar": [n.content for n in my_notes],
    }


def _fuzzy_has(q_words: list, keywords: list) -> bool:
    """Matches exact substrings or close typos (e.g. 'tovuk'~'tovuq', 'davmat'~'davomat')."""
    q_joined = " ".join(q_words)
    for kw in keywords:
        if kw in q_joined:
            return True
        for w in q_words:
            if len(w) >= 4 and difflib.SequenceMatcher(None, w, kw).ratio() >= 0.74:
                return True
    return False


def _local_db_answer(question: str, role: str, ctx: dict) -> str:
    """Typo-tolerant Uzbek Q&A covering all project modules when Gemini is overloaded."""
    q = question.lower().strip()
    q_words = re.findall(r"[a-zA-Z0-9'‘’ʻ]+", q)

    if _fuzzy_has(q_words, ["salom", "assalom", "qalay", "yordam", "qila olasan"]):
        return (
            "Assalomu alaykum! Men Uychi Parranda AI yordamchisiman.\n"
            "Men xodimlar, telefon raqamlar, davomat, topshiriqlar, ombor/yem, tuxum hisobotlari, qushlar vazni, filiallar, jadvallar, chat, foto-hisobot va ilovadan foydalanish bo‘yicha barcha savollarga javob bera olaman."
        )

    if _fuzzy_has(q_words, ["qanday", "qanaqa", "parol", "mikrofon", "ovozli", "kamera", "bildirishnoma", "signal"]):
        return APP_GUIDE_UZ

    if _fuzzy_has(q_words, ["chat", "elon", "xabar"]):
        msgs = ctx.get("songgi_chat", [])
        if not msgs:
            return "💬 Umumiy chatda hozircha xabarlar yo‘q."
        return "💬 So‘nggi chat xabarlari:\n" + "\n".join(
            f"• {m['kim']}{' [E’LON]' if m.get('elon') else ''}: {m['matn']}" for m in msgs[:5]
        )

    if _fuzzy_has(q_words, ["foto", "rasm", "galereya", "surat"]):
        photos = ctx.get("foto_hisobotlar", [])
        if not photos:
            return "📸 Hozircha yuklangan foto-hisobotlar yo‘q. Ko‘proq -> Kamera orqali yuklashingiz mumkin."
        return f"📸 So‘nggi foto-hisobotlar ({len(photos)} ta):\n" + "\n".join(
            f"• {p.get('sarlavha')} ({p.get('kim', role)}, {p['vaqt']})" for p in photos[:5]
        )

    if _fuzzy_has(q_words, ["zametka", "eslatma"]):
        notes = ctx.get("shaxsiy_zametkalar", [])
        if not notes:
            return "📝 Sizda hozircha shaxsiy zametkalar yo‘q."
        return "📝 Shaxsiy zametkalaringiz:\n" + "\n".join(f"• {n}" for n in notes[:5])

    if role not in ANALYST_ROLES:
        tasks = ctx.get("sizning_topshiriqlaringiz", [])
        sched = ctx.get("kunlik_grafik", [])
        done = sum(1 for m in sched if m["holat"] == "bajarildi")
        if _fuzzy_has(q_words, ["grafik", "bosqich", "jadval", "vaqt", "soat", "navbatdagi", "holat", "umumiy"]):
            lines = [f"• {m['vaqt']} — {m['nomi']} ({m['holat']})" for m in sched[:6]]
            return f"📅 Sizning grafigingiz ({done}/{len(sched)} bajarildi):\n" + "\n".join(lines)
        if _fuzzy_has(q_words, ["topshiriq", "vazifa", "ish"]):
            if not tasks:
                return "✅ Sizga biriktirilgan faol topshiriqlar yo‘q."
            return "📋 Sizning topshiriqlaringiz:\n" + "\n".join(f"• {t['sarlavha']} ({t['holat']})" for t in tasks[:5])
        return "Kechirasiz, bu savol bo‘yicha ma’lumotim yo‘q (buni bilmayman). Siz o‘z grafigingiz, topshiriqlaringiz, chat va ilova qo‘llanmasi haqida so‘rashingiz mumkin."

    if _fuzzy_has(q_words, ["telefon", "raqam", "nomer", "xodimlar", "lavozim", "direktor", "slesar", "veterinar", "elektrik", "qorovul", "oshpaz", "tozalik", "haydovchi", "kadrlar", "statistikachi"]):
        users = ctx.get("xodimlar", [])
        matched = [u for u in users if any(w in (u["rol"] + " " + u["ism"]).lower() for w in q_words if len(w) >= 4)]
        target = matched if matched else users
        lines = [f"• {u['ism']} ({u['rol']}) — {u['telefon'] or 'raqam yo‘q'}" for u in target[:12]]
        return f"👤 Xodimlar ({len(target)} ta):\n" + "\n".join(lines)

    if _fuzzy_has(q_words, ["grafik", "bosqich", "jadval", "vaqt", "soat"]):
        sched = ctx.get("jadvallar", [])
        lines = [f"• [{m['rol']}] {m['vaqt']} — {m['nomi']} ({m['holat']})" for m in sched[:8]]
        return "⏱ Bo‘limlar kunlik grafigidan:\n" + "\n".join(lines)

    if _fuzzy_has(q_words, ["davomat", "kelmadi", "kelgan", "xodim", "ishchi", "kimlar"]):
        present = ctx.get("davomat_kelganlar", [])
        absent = ctx.get("davomat_kelmaganlar", [])
        return (
            f"👥 Davomat tahlili ({ctx['sana']}):\n"
            f"• Kelganlar ({len(present)} ta): {', '.join(present[:8]) or 'yo‘q'}\n"
            f"• Hali belgilanmaganlar ({len(absent)} ta): {', '.join(absent[:8]) or 'hamma kelgan'}"
        )

    if _fuzzy_has(q_words, ["topshiriq", "kechik", "vazifa", "ishlar", "baho", "yulduz"]):
        tasks = ctx.get("faol_topshiriqlar", [])
        done_cnt = ctx.get("bajarilgan_topshiriqlar_soni", 0)
        if not tasks:
            return f"✅ Faol topshiriqlar yo‘q (bajarilganlar: {done_cnt} ta)."
        lines = [f"• {t['sarlavha']} ({t['rol']}, muddat: {t.get('muddat') or '-'})" for t in tasks[:6]]
        return f"📋 Faol topshiriqlar ({len(tasks)} ta, bajarilgan: {done_cnt}):\n" + "\n".join(lines)

    if _fuzzy_has(q_words, ["ombor", "yem", "zahira", "zaxira", "dori", "kombikorm", "bugdoy", "qoldi", "tara"]):
        low = ctx.get("kam_qolgan_zahira", [])
        inv = ctx.get("ombor_zaxiralari", [])
        return (
            f"📦 Ombor va yem holati:\n"
            f"• Kam qolganlar ({len(low)} ta): {', '.join(low) or 'yo‘q'}\n"
            f"• Asosiy zaxiralar:\n  - " + "\n  - ".join(inv[:8])
        )

    if _fuzzy_has(q_words, ["filial", "qush", "tovuq", "parranda", "sigim", "manzil", "chortoq", "pop", "yangiqorgon", "kosonsoy", "norin"]):
        branches = ctx.get("filiallar", [])
        total_birds = sum(b.get("qushlar", 0) for b in branches)
        lines = [f"• {b['nomi']} ({b['manzil']}): {b['qushlar']:,}/{b['sigim']:,} qush, reja: {b['kunlik_tuxum_reja']:,} tuxum, rahbar: {b['rahbar']}" for b in branches]
        return f"🏭 Filiallar ({len(branches)} ta, jami {total_birds:,} qush):\n" + "\n".join(lines)

    if _fuzzy_has(q_words, ["tuxum", "hisobot", "harorat", "nobud", "kunlik"]):
        reps = ctx.get("songgi_kunlik_hisobotlar", [])
        if not reps:
            return "📝 Hozircha kunlik ishlab chiqarish hisobotlari kiritilmagan."
        lines = [f"• {r['sana']} ({r['bino']}): 🥚 {r['tuxum']} tuxum, 🌾 {r['yem_kg']} kg yem, 🌡 {r['harorat']}°C, nobud: {r['nobud']}" for r in reps[:5]]
        return "📝 So‘nggi kunlik hisobotlar:\n" + "\n".join(lines)

    if _fuzzy_has(q_words, ["vazn", "gram", "ogirlik"]):
        ws = ctx.get("songgi_vaznlar", [])
        if not ws:
            return "⚖️ Hozircha qushlar vazni bo‘yicha o‘lchovlar kiritilmagan."
        lines = [f"• {w['bino']}: {w['ortacha_g']} g (me’yor: {w['meyor_g']} g)" for w in ws[:5]]
        return "⚖️ So‘nggi vazn o‘lchovlari:\n" + "\n".join(lines)

    if _fuzzy_has(q_words, ["umumiy", "holat", "statistika", "bugun", "nima"]):
        present = ctx.get("davomat_kelganlar", [])
        absent = ctx.get("davomat_kelmaganlar", [])
        tasks = ctx.get("faol_topshiriqlar", [])
        low = ctx.get("kam_qolgan_zahira", [])
        branches = ctx.get("filiallar", [])
        total_birds = sum(b.get("qushlar", 0) for b in branches)
        return (
            f"📊 Bugungi umumiy holat ({ctx['sana']}):\n"
            f"• Jami qushlar ({len(branches)} filial): {total_birds:,} ta\n"
            f"• Davomat: {len(present)} kelgan, {len(absent)} belgilanmagan\n"
            f"• Faol topshiriqlar: {len(tasks)} ta\n"
            f"• Kam qolgan zahiralar: {len(low)} ta"
        )

    return (
        "Kechirasiz, bu savol bo‘yicha aniq ma’lumotim yo‘q (buni bilmayman).\n"
        "Men xodimlar, telefon raqamlar, davomat, ombor/yem, tuxum hisobotlari, qushlar vazni, filiallar, jadvallar, chat, foto-hisobot va ilova qo‘llanmasi haqida javob bera olaman."
    )


def ask_farm_ai_analyst(question: str, role: str, user_name: str, user_id: int = 1) -> str:
    """Answers farm management, project, or shift questions grounded in live DB data."""
    ctx = _build_grounded_context_dict(role, user_id=user_id)
    context_json = json.dumps(ctx, ensure_ascii=False)
    system_prompt = (
        "Siz 'Uychi Parranda' fabrikasining aqlli AI yordamchisi va tahlilchisisiz.\n"
        "Qoidalar:\n"
        "1. Foydalanuvchi yozishda imlo xato qilsa ham (masalan 'tovuk', 'chortok', 'davmat', 'telifon'), ma'nosini tushunib to'g'ri javob bering.\n"
        "2. Loyiha ichidagi barcha ma'lumotlar (xodimlar, telefonlar, davomat, topshiriqlar, ombor, vazn, filiallar, jadvallar, chat, foto-hisobotlar, zametkalar) va ilovadan foydalanish bo'yicha savollarga aniq o'zbek tilida javob bering.\n"
        "3. Agar savol javobini haqiqatan bilmasangiz yoki bazada bu ma'lumot bo'lmasa, taxmin qilmang — ochiqcha 'Kechirasiz, buni bilmayman (bazada bunday ma'lumot yo'q)' deb ayting.\n"
        f"{APP_GUIDE_UZ}\n"
        f"Foydalanuvchi: {user_name} (Rol: {role})\n"
        f"Real baza ma'lumotlari (JSON): {context_json}"
    )

    api_key = Config.GEMINI_API_KEY or os.getenv('GEMINI_API_KEY')
    if api_key:
        try:
            return _call_gemini_rest(
                parts=[{"text": f"{system_prompt}\n\nSavol: {question}"}],
                temperature=0.2,
                json_mode=False,
            )
        except Exception:
            pass

    openrouter_key = Config.OPENROUTER_API_KEY or os.getenv('OPENROUTER_API_KEY')
    if openrouter_key:
        try:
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
                timeout=15.0,
            )
            if resp.status_code == 200:
                data = resp.json()
                return (data["choices"][0]["message"]["content"] or "Javob olinmadi.").strip()
        except Exception:
            pass

    return _local_db_answer(question, role, ctx)
