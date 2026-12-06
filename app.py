"""
UYCHI PARRANDA - Parrandachilik Fabrikasi Boshqaruv Tizimi
Main Flask REST API Server
"""

import os
from datetime import datetime, timedelta, timezone
from functools import wraps
from flask import Flask, request, jsonify, session, send_from_directory
from flask_cors import CORS
from config import Config
from models import (
    db, User, Branch, Attendance, Task, SlesarMilestoneModel,
    DailyFactoryReportModel, PhotoReportModel, ChatMessageModel,
    BranchInventoryItemModel, ChickenWeightRecordModel, PersonalNoteModel, AuditLogModel,
    PushSubscriptionModel, FCMDeviceTokenModel,
    TuxumDispatchPlanModel, TuxumCoopRecordModel, TuxumWeightRecordModel
)
from push_service import init_scheduler, broadcast_push_notification

BASE_DIR = os.path.abspath(os.path.dirname(__file__))

app = Flask(__name__, static_folder=None)
app.config.from_object(Config)

# Enable CORS for React Native (Expo) mobile clients & local dev
CORS(app, resources={r"/*": {"origins": "*"}}, supports_credentials=True)

db.init_app(app)

with app.app_context():
    try:
        db.create_all()
        # Safe migration for role column on slesar_milestones
        try:
            from sqlalchemy import inspect, text
            insp = inspect(db.engine)
            cols = [c['name'] for c in insp.get_columns('slesar_milestones')]
            if 'role' not in cols:
                db.session.execute(text("ALTER TABLE slesar_milestones ADD COLUMN role VARCHAR(64) DEFAULT 'slesar'"))
                db.session.commit()
            if db.engine.dialect.name == 'postgresql':
                db.session.execute(text("ALTER TABLE photo_reports ALTER COLUMN timestamp TYPE VARCHAR(32)"))
                db.session.commit()
            if insp.has_table('tuxum_weight_records'):
                tw_cols = [c['name'] for c in insp.get_columns('tuxum_weight_records')]
                if 'egg_type' not in tw_cols:
                    db.session.execute(text("ALTER TABLE tuxum_weight_records ADD COLUMN egg_type VARCHAR(32) DEFAULT 'oddiy'"))
                    db.session.commit()
                if 'batch_fleyka_count' not in tw_cols:
                    db.session.execute(text("ALTER TABLE tuxum_weight_records ADD COLUMN batch_fleyka_count FLOAT DEFAULT 10.0"))
                    db.session.commit()
                if 'batch_kg' not in tw_cols:
                    db.session.execute(text("ALTER TABLE tuxum_weight_records ADD COLUMN batch_kg FLOAT"))
                    db.session.commit()
            if insp.has_table('chat_messages'):
                cm_cols = [c['name'] for c in insp.get_columns('chat_messages')]
                if 'recipient_id' not in cm_cols:
                    db.session.execute(text("ALTER TABLE chat_messages ADD COLUMN recipient_id INTEGER"))
                    db.session.commit()
                if 'recipient_name' not in cm_cols:
                    db.session.execute(text("ALTER TABLE chat_messages ADD COLUMN recipient_name VARCHAR(128)"))
                    db.session.commit()
                if 'recipient_role' not in cm_cols:
                    db.session.execute(text("ALTER TABLE chat_messages ADD COLUMN recipient_role VARCHAR(64)"))
                    db.session.commit()
        except Exception as mig_err:
            db.session.rollback()
            print(f"[DB MIGRATION INFO] {mig_err}")

        from seed_data import seed_database, ensure_role_milestones_seeded, ensure_tuxumchi_seeded
        if User.query.count() == 0:
            seed_database(app)
        else:
            ensure_role_milestones_seeded()
            ensure_tuxumchi_seeded()
    except Exception as e:
        print(f"[DB WARNING] db.create_all() xatosi (baza ulanishi tekshirilishi kerak): {e}")

# Initialize APScheduler for automated background alerts
init_scheduler(app)



# Auth Decorator
def login_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session:
            # Also support Authorization header Bearer token / username for API clients
            auth_header = request.headers.get('Authorization')
            if not auth_header:
                return jsonify({'error': 'Avtorizatsiyadan o\'tilmagan'}), 401
        return f(*args, **kwargs)
    return decorated_function


# -------------------------------------------------------------
# 1. AUTHENTICATION & USERS
# -------------------------------------------------------------

@app.route('/api/auth/login', methods=['POST'])
def api_login():
    data = request.get_json() or {}
    username = data.get('username')
    password = data.get('password')

    user = User.query.filter_by(username=username).first()
    if not user or not user.check_password(password):
        return jsonify({'success': False, 'message': 'Login yoki parol noto\'g\'ri'}), 401
    if not user.is_active:
        return jsonify({'success': False, 'message': 'Akkauntingiz faolsizlantirilgan'}), 403

    session['user_id'] = user.id
    session['username'] = user.username
    session['role'] = user.role
    session['full_name'] = user.full_name

    # Automatic Arrival Attendance Check-In on login if not already recorded today
    today_str = datetime.now().strftime('%Y-%m-%d')
    existing_att = Attendance.query.filter_by(user_id=user.id, date=today_str).first()
    if not existing_att:
        now_time = datetime.now().strftime('%H:%M:%S')
        new_att = Attendance(
            user_id=user.id,
            user_name=user.full_name,
            role=user.role,
            date=today_str,
            check_in_time=now_time,
            status='keldi'
        )
        db.session.add(new_att)
        db.session.commit()

    return jsonify({
        'success': True,
        'user': user.to_dict(),
        'message': f'Xush kelibsiz, {user.full_name}!'
    })


KADRLAR_CREATABLE_ROLES = ('ish_boshqaruvchi',)
ISH_BOSHQARUVCHI_CREATABLE_ROLES = (
    'slesar', 'tuxumchi', 'veterinar', 'elektrik',
    'haydovchi_tuxum', 'haydovchi_yem', 'qorovul', 'oshpaz', 'tozalik'
)


@app.route('/api/auth/users', methods=['GET'])
def get_all_users():
    include_inactive = request.args.get('includeInactive') == '1'
    query = User.query
    if not include_inactive:
        query = query.filter_by(is_active=True)
    users = query.order_by(User.id.asc()).all()
    return jsonify([u.to_dict() for u in users])


@app.route('/api/auth/users', methods=['POST'])
def create_user_by_role():
    data = request.get_json() or {}
    creator_role = (data.get('creatorRole') or session.get('role') or '').strip()

    if creator_role == 'kadrlar':
        allowed_roles = KADRLAR_CREATABLE_ROLES
    elif creator_role == 'ish_boshqaruvchi':
        allowed_roles = ISH_BOSHQARUVCHI_CREATABLE_ROLES
    else:
        return jsonify({'error': 'Sizda yangi xodim qo‘shish huquqi yo‘q'}), 403

    target_role = (data.get('role') or '').strip()
    if target_role not in allowed_roles:
        return jsonify({'error': 'Siz ushbu lavozim uchun odam qo‘sha olmaysiz'}), 403

    full_name = (data.get('fullName') or '').strip()
    username = (data.get('username') or '').strip().lower()
    password = (data.get('password') or '12345').strip() or '12345'
    phone = (data.get('phone') or '').strip() or None
    branch_id = (data.get('branchId') or session.get('branch_id') or 'chortoq').strip()

    if not full_name or not username:
        return jsonify({'error': 'F.I.Sh va login kiritilishi shart'}), 400

    if User.query.filter_by(username=username).first():
        return jsonify({'error': f'"{username}" logini allaqachon mavjud'}), 409

    u = User(
        username=username,
        full_name=full_name,
        role=target_role,
        phone=phone,
        branch_id=branch_id,
        is_active=True,
    )
    u.set_password(password)
    db.session.add(u)
    db.session.commit()
    return jsonify({'success': True, 'user': u.to_dict()}), 201


@app.route('/api/auth/users/<int:uid>/status', methods=['PUT'])
def toggle_user_active_status(uid):
    data = request.get_json() or {}
    actor_role = (data.get('actorRole') or session.get('role') or '').strip()

    if actor_role == 'kadrlar':
        allowed_roles = KADRLAR_CREATABLE_ROLES
    elif actor_role == 'ish_boshqaruvchi':
        allowed_roles = ISH_BOSHQARUVCHI_CREATABLE_ROLES
    else:
        return jsonify({'error': 'Sizda xodim holatini o‘zgartirish huquqi yo‘q'}), 403

    target = User.query.get(uid)
    if not target:
        return jsonify({'error': 'Foydalanuvchi topilmadi'}), 404

    if target.role not in allowed_roles:
        return jsonify({'error': 'Siz ushbu lavozimdagi xodimni bloklay olmaysiz'}), 403

    target.is_active = bool(data.get('isActive', False))
    db.session.commit()
    return jsonify({'success': True, 'user': target.to_dict()})


@app.route('/api/auth/change-password', methods=['POST'])
def change_password():
    data = request.get_json() or {}
    user_id = data.get('userId') or session.get('user_id')
    current_pw = data.get('currentPassword')
    new_pw = data.get('newPassword')
    new_uname = data.get('newUsername')

    user = User.query.get(user_id)
    if not user:
        return jsonify({'success': False, 'message': 'Foydalanuvchi topilmadi'}), 404

    if current_pw and not user.check_password(current_pw):
        return jsonify({'success': False, 'message': 'Hozirgi parol noto\'g\'ri'}), 400

    if new_pw:
        user.set_password(new_pw)
    if new_uname:
        user.username = new_uname

    db.session.commit()
    return jsonify({'success': True, 'message': 'Parol muvaffaqiyatli o\'zgartirildi', 'user': user.to_dict()})


# -------------------------------------------------------------
# 2. ENTERPRISE BRANCHES (5 FILIAL)
# -------------------------------------------------------------

@app.route('/api/branches', methods=['GET'])
def get_branches():
    branches = Branch.query.all()
    return jsonify([b.to_dict() for b in branches])


@app.route('/api/branches/<branch_id>', methods=['PUT'])
def update_branch(branch_id):
    data = request.get_json() or {}
    b = Branch.query.filter_by(branch_id=branch_id).first()
    if not b:
        return jsonify({'error': 'Filial topilmadi'}), 404

    b.name = data.get('name', b.name)
    b.bird_capacity = data.get('birdCapacity', b.bird_capacity)
    b.current_birds = data.get('currentBirds', b.current_birds)
    b.daily_egg_target = data.get('dailyEggTarget', b.daily_egg_target)
    b.manager_name = data.get('managerName', b.manager_name)
    db.session.commit()
    return jsonify({'success': True, 'branch': b.to_dict()})


# -------------------------------------------------------------
# 3. ATTENDANCE & SUBSTITUTION (DAVOMAT VA O'RINBOSARLIK)
# -------------------------------------------------------------

@app.route('/api/attendance', methods=['GET'])
def get_attendance():
    date_filter = request.args.get('date', datetime.now().strftime('%Y-%m-%d'))
    records = Attendance.query.filter_by(date=date_filter).all()
    return jsonify([r.to_dict() for r in records])


@app.route('/api/attendance/check-in', methods=['POST'])
def attendance_check_in():
    data = request.get_json() or {}
    user_id = data.get('userId') or session.get('user_id', 1)
    user = User.query.get(user_id)
    if not user:
        return jsonify({'error': 'Foydalanuvchi topilmadi'}), 404

    today_str = datetime.now().strftime('%Y-%m-%d')
    now_time = datetime.now().strftime('%H:%M:%S')

    att = Attendance.query.filter_by(user_id=user_id, date=today_str).first()
    is_sub = data.get('isSubstitution', False)

    if not att:
        att = Attendance(
            user_id=user_id,
            user_name=user.full_name,
            role=user.role,
            date=today_str,
            check_in_time=now_time,
            is_substitution=is_sub,
            original_worker_name=data.get('originalWorkerName'),
            substitute_worker_name=data.get('substituteWorkerName'),
            status='orinbosar_bilan' if is_sub else 'keldi',
            notes=data.get('notes')
        )
        db.session.add(att)
    else:
        att.check_in_time = now_time
        att.is_substitution = is_sub
        att.status = 'orinbosar_bilan' if is_sub else 'keldi'

    db.session.commit()
    return jsonify({'success': True, 'attendance': att.to_dict()})


# -------------------------------------------------------------
# 4. SLESAR 10 MILESTONES & 3-MINUTE ALERTS
# -------------------------------------------------------------

@app.route('/api/slesar/milestones', methods=['GET'])
@app.route('/api/milestones', methods=['GET'])
def get_milestones():
    role_filter = request.args.get('role') or session.get('role')
    query = SlesarMilestoneModel.query
    if role_filter and role_filter != 'all':
        query = query.filter(
            (SlesarMilestoneModel.role == role_filter)
            | ((SlesarMilestoneModel.role.is_(None)) & (role_filter == 'slesar'))
        )
    milestones = query.order_by(SlesarMilestoneModel.time.asc()).all()
    return jsonify([m.to_dict() for m in milestones])


@app.route('/api/slesar/milestones/<int:mid>/complete', methods=['POST'])
def complete_milestone(mid):
    m = SlesarMilestoneModel.query.get(mid)
    if not m:
        return jsonify({'error': 'Bosqich topilmadi'}), 404

    data = request.get_json() or {}
    m.status = 'bajarildi'
    m.completed_at = datetime.now().strftime('%H:%M:%S')
    m.notes = data.get('notes', m.notes)
    db.session.commit()
    return jsonify({'success': True, 'milestone': m.to_dict()})


@app.route('/api/slesar/milestones/<int:mid>', methods=['PUT'])
def update_milestone(mid):
    m = SlesarMilestoneModel.query.get(mid)
    if not m:
        return jsonify({'error': 'Bosqich topilmadi'}), 404

    data = request.get_json() or {}
    if 'time' in data and data['time']:
        m.time = data['time']
        # 3 daqiqa oldin ogohlantirish vaqtini hisoblash
        try:
            hh, mm = map(int, m.time.split(':')[:2])
            total_min = max(0, hh * 60 + mm - 3)
            m.alert_time = f"{total_min // 60:02d}:{total_min % 60:02d}"
        except Exception:
            pass
    if 'title' in data and data['title']:
        m.title = data['title']
    if 'description' in data:
        m.description = data['description']
    db.session.commit()
    return jsonify({'success': True, 'milestone': m.to_dict()})


@app.route('/api/slesar/milestones', methods=['POST'])
@app.route('/api/milestones', methods=['POST'])
def create_milestone():
    data = request.get_json() or {}
    t = (data.get('time') or '').strip()
    title = (data.get('title') or '').strip()
    role = (data.get('role') or session.get('role') or 'slesar').strip()
    if not t or not title:
        return jsonify({'error': 'Vaqt va nom majburiy'}), 400
    alert_t = data.get('alertTime')
    if not alert_t:
        try:
            hh, mm = map(int, t.split(':')[:2])
            total_min = max(0, hh * 60 + mm - 3)
            alert_t = f"{total_min // 60:02d}:{total_min % 60:02d}"
        except Exception:
            alert_t = t
    m = SlesarMilestoneModel(
        role=role,
        time=t,
        alert_time=alert_t,
        title=title,
        description=data.get('description', ''),
        status='kutilmoqda'
    )
    db.session.add(m)
    db.session.commit()
    return jsonify({'success': True, 'milestone': m.to_dict()}), 201


@app.route('/api/slesar/milestones/<int:mid>', methods=['DELETE'])
def delete_milestone(mid):
    m = SlesarMilestoneModel.query.get(mid)
    if not m:
        return jsonify({'error': 'Bosqich topilmadi'}), 404
    db.session.delete(m)
    db.session.commit()
    return jsonify({'success': True})


@app.route('/api/slesar/milestones/reset', methods=['POST'])
@app.route('/api/milestones/reset', methods=['POST'])
def reset_milestones():
    data = request.get_json(silent=True) or {}
    role_filter = data.get('role') or request.args.get('role')
    query = SlesarMilestoneModel.query
    if role_filter and role_filter != 'all':
        query = query.filter_by(role=role_filter)
    for m in query.all():
        m.status = 'kutilmoqda'
        m.completed_at = None
    db.session.commit()
    return jsonify({'success': True})


# -------------------------------------------------------------
# 5. TASKS & 1-5 STARS EVALUATION
# -------------------------------------------------------------

@app.route('/api/tasks', methods=['GET'])
def get_tasks():
    role_filter = request.args.get('role')
    viewer_role = (request.args.get('viewerRole') or session.get('role') or '').strip()
    viewer_name = (request.args.get('viewerName') or session.get('full_name') or '').strip()
    query = Task.query
    if viewer_role in ('direktor', 'ish_boshqaruvchi'):
        # Rahbarlar boshqa xodimlarning shaxsiy eslatmalarini ko'rmaydi, faqat rahbarlar bergan topshiriqlar va o'z eslatmalarini ko'radi
        query = query.filter(
            (Task.assigned_by_role.is_(None))
            | (Task.assigned_by_role != Task.assigned_to_role)
            | ((Task.assigned_to_role == viewer_role) & (Task.assigned_by_name == viewer_name if viewer_name else True))
        )
        if role_filter and role_filter != 'all':
            query = query.filter_by(assigned_to_role=role_filter)
    elif viewer_role:
        query = query.filter_by(assigned_to_role=viewer_role)
        if viewer_name:
            query = query.filter(
                (Task.assigned_by_role != Task.assigned_to_role)
                | (Task.assigned_by_name == viewer_name)
            )
    elif role_filter and role_filter != 'all':
        query = query.filter_by(assigned_to_role=role_filter)
    tasks = query.order_by(Task.id.desc()).all()
    return jsonify([t.to_dict() for t in tasks])


@app.route('/api/tasks', methods=['POST'])
def create_task():
    data = request.get_json() or {}
    task = Task(
        title=data.get('title'),
        description=data.get('description'),
        assigned_by_name=data.get('assignedByName', 'Ish boshqaruvchi'),
        assigned_by_role=data.get('assignedByRole', 'ish_boshqaruvchi'),
        assigned_to_role=data.get('assignedToRole', 'slesar'),
        assigned_to_name=data.get('assignedToName', 'Mas\'ul xodim'),
        building=data.get('building', '1-Bino'),
        priority=data.get('priority', 'orta'),
        due_time=data.get('dueTime')
    )
    db.session.add(task)
    db.session.commit()

    # Send background Push Notification only when assigned to another role
    if task.assigned_to_role != task.assigned_by_role:
        try:
            broadcast_push_notification(
                app,
                payload_dict={
                    'title': f'📋 Yangi topshiriq: {task.title}',
                    'body': f'{task.assigned_by_name} sizga yangi topshiriq biriktirdi ({task.priority.upper()})',
                    'icon': '/pwa-192x192.png',
                    'url': '/tasks'
                },
                role=task.assigned_to_role
            )
        except Exception as e:
            app.logger.warning(f"Push task broadcast error: {e}")

    return jsonify({'success': True, 'task': task.to_dict()})


@app.route('/api/tasks/<int:tid>/status', methods=['PUT'])
def update_task_status(tid):
    data = request.get_json() or {}
    task = Task.query.get(tid)
    if not task:
        return jsonify({'error': 'Vazifa topilmadi'}), 404

    task.status = data.get('status', task.status)
    if task.status == 'bajarildi':
        task.completed_at = datetime.now().strftime('%H:%M:%S')
    db.session.commit()
    return jsonify({'success': True, 'task': task.to_dict()})


@app.route('/api/tasks/<int:tid>/evaluate', methods=['POST'])
def evaluate_task(tid):
    data = request.get_json() or {}
    task = Task.query.get(tid)
    if not task:
        return jsonify({'error': 'Vazifa topilmadi'}), 404

    task.evaluation_score = data.get('score', 5) # 1 - 5 yulduz
    task.evaluation_note = data.get('note', '')
    task.evaluated_by_name = data.get('evaluatedByName', session.get('full_name', 'Direktor'))
    task.status = 'tasdiqlandi'
    db.session.commit()
    return jsonify({'success': True, 'task': task.to_dict()})


@app.route('/api/tasks/<int:tid>', methods=['PUT'])
def update_task(tid):
    data = request.get_json() or {}
    task = Task.query.get(tid)
    if not task:
        return jsonify({'error': 'Vazifa topilmadi'}), 404
    for field, key in [
        ('title', 'title'),
        ('description', 'description'),
        ('building', 'building'),
        ('due_time', 'dueTime'),
        ('assigned_to_role', 'assignedToRole'),
        ('assigned_to_name', 'assignedToName'),
    ]:
        if key in data:
            setattr(task, field, data[key])
    db.session.commit()
    return jsonify({'success': True, 'task': task.to_dict()})


@app.route('/api/tasks/<int:tid>', methods=['DELETE'])
def delete_task(tid):
    task = Task.query.get(tid)
    if not task:
        return jsonify({'error': 'Vazifa topilmadi'}), 404
    db.session.delete(task)
    db.session.commit()
    return jsonify({'success': True})


# -------------------------------------------------------------
# 6. INVENTORY & WAREHOUSE (OMBOR VA ZAXIRA)
# -------------------------------------------------------------

@app.route('/api/inventory', methods=['GET'])
def get_inventory():
    branch_id = request.args.get('branchId')
    query = BranchInventoryItemModel.query
    if branch_id:
        query = query.filter_by(branch_id=branch_id)
    items = query.all()
    return jsonify([i.to_dict() for i in items])


@app.route('/api/inventory', methods=['POST'])
def add_inventory():
    data = request.get_json() or {}
    item = BranchInventoryItemModel(
        branch_id=data.get('branchId', 'chortoq'),
        name=data.get('name'),
        category=data.get('category', 'yem'),
        quantity=float(data.get('quantity', 0)),
        unit=data.get('unit', 'kg'),
        min_threshold=float(data.get('minThreshold', 100)),
        last_updated=datetime.now().strftime('%Y-%m-%d %H:%M')
    )
    db.session.add(item)
    db.session.commit()
    return jsonify({'success': True, 'item': item.to_dict()})


@app.route('/api/inventory/<int:item_id>', methods=['PUT'])
def update_inventory_quantity(item_id):
    data = request.get_json() or {}
    item = BranchInventoryItemModel.query.get(item_id)
    if not item:
        return jsonify({'error': 'Mahsulot topilmadi'}), 404

    if 'quantity' in data:
        item.quantity = float(data['quantity'])
    item.last_updated = datetime.now().strftime('%Y-%m-%d %H:%M')
    db.session.commit()
    return jsonify({'success': True, 'item': item.to_dict()})


@app.route('/api/inventory/<int:item_id>', methods=['DELETE'])
def delete_inventory_item(item_id):
    item = BranchInventoryItemModel.query.get(item_id)
    if not item:
        return jsonify({'error': 'Mahsulot topilmadi'}), 404
    db.session.delete(item)
    db.session.commit()
    return jsonify({'success': True})


# -------------------------------------------------------------
# 7. CHICKEN WEIGHTS (PARRANDALAR VAZNI)
# -------------------------------------------------------------

@app.route('/api/weights', methods=['GET'])
def get_weights():
    branch_id = request.args.get('branchId')
    query = ChickenWeightRecordModel.query
    if branch_id:
        query = query.filter_by(branch_id=branch_id)
    records = query.order_by(ChickenWeightRecordModel.id.desc()).all()
    return jsonify([r.to_dict() for r in records])


@app.route('/api/weights', methods=['POST'])
def add_weight_record():
    data = request.get_json() or {}
    rec = ChickenWeightRecordModel(
        branch_id=data.get('branchId', 'chortoq'),
        building=data.get('building', '1-Bino'),
        cage_number=data.get('cageNumber', 'Qafas-A1'),
        batch_number=data.get('batchNumber'),
        bird_age_days=int(data.get('birdAgeDays', 30)),
        sample_size=int(data.get('sampleSize', 10)),
        avg_weight_grams=float(data.get('avgWeightGrams', 1850)),
        target_weight_grams=float(data.get('targetWeightGrams', 1800)),
        measured_by=data.get('measuredBy', 'Veterinar'),
        measured_date=data.get('measuredDate', datetime.now().strftime('%Y-%m-%d')),
        notes=data.get('notes')
    )
    db.session.add(rec)
    db.session.commit()
    return jsonify({'success': True, 'record': rec.to_dict()})


@app.route('/api/weights/<int:wid>', methods=['DELETE'])
def delete_weight_record(wid):
    rec = ChickenWeightRecordModel.query.get(wid)
    if not rec:
        return jsonify({'error': 'Vazn yozuvi topilmadi'}), 404
    db.session.delete(rec)
    db.session.commit()
    return jsonify({'success': True})


# -------------------------------------------------------------
# 8. GENERAL CHAT & MESSAGES
# -------------------------------------------------------------

DIRECTOR_CHAT_ROLES = ('kadrlar', 'statistikachi', 'ish_boshqaruvchi')


@app.route('/api/chat', methods=['GET'])
def get_chat_messages():
    viewer_role = (request.args.get('role') or session.get('role') or '').strip()
    raw_user_id = request.args.get('userId') or session.get('user_id')
    peer_id = request.args.get('peerId')
    query = ChatMessageModel.query

    if viewer_role == 'direktor':
        # Direktor faqat Kadrlar, Statistikachi va Ish boshqaruvchi bilan 1-on-1 yozishmalarni ko'radi
        if not raw_user_id:
            return jsonify([])
        try:
            uid = int(raw_user_id)
        except (TypeError, ValueError):
            return jsonify([])
        query = query.filter(
            ((ChatMessageModel.sender_id == uid) & (ChatMessageModel.recipient_role.in_(DIRECTOR_CHAT_ROLES)))
            | ((ChatMessageModel.recipient_id == uid) & (ChatMessageModel.sender_role.in_(DIRECTOR_CHAT_ROLES)))
        )
    elif raw_user_id:
        try:
            uid = int(raw_user_id)
            if peer_id == 'all':
                query = query.filter(ChatMessageModel.recipient_id.is_(None))
            elif peer_id:
                pid = int(peer_id)
                query = query.filter(
                    ((ChatMessageModel.sender_id == uid) & (ChatMessageModel.recipient_id == pid))
                    | ((ChatMessageModel.sender_id == pid) & (ChatMessageModel.recipient_id == uid))
                )
            else:
                query = query.filter(
                    (ChatMessageModel.recipient_id.is_(None))
                    | (ChatMessageModel.sender_id == uid)
                    | (ChatMessageModel.recipient_id == uid)
                )
        except (TypeError, ValueError):
            query = query.filter(ChatMessageModel.recipient_id.is_(None))
    else:
        query = query.filter(ChatMessageModel.recipient_id.is_(None))

    messages = query.order_by(ChatMessageModel.id.desc()).limit(200).all()
    messages.reverse()
    return jsonify([m.to_dict() for m in messages])


@app.route('/api/chat', methods=['POST'])
def send_chat_message():
    data = request.get_json() or {}
    sender_role = (data.get('senderRole') or session.get('role') or 'ishchi').strip()
    sender_id = data.get('senderId') or session.get('user_id')
    sender_name = data.get('senderName', 'Xodim')
    message_text = (data.get('message') or '').strip()
    if not message_text and not data.get('attachmentUrl'):
        return jsonify({'error': 'Xabar matni bo‘sh bo‘lmasligi kerak'}), 400

    raw_recipient_id = data.get('recipientId')
    recipient_id = None
    recipient_name = None
    recipient_role = None
    if raw_recipient_id not in (None, '', 0, '0', 'all'):
        try:
            recipient_id = int(raw_recipient_id)
            rec_user = User.query.get(recipient_id)
            if rec_user:
                if rec_user.role == 'direktor' and sender_role not in DIRECTOR_CHAT_ROLES:
                    return jsonify({'error': 'Direktorga faqat Kadrlar, Statistikachi va Ish boshqaruvchi yoza oladi'}), 403
                if sender_role == 'direktor' and rec_user.role not in DIRECTOR_CHAT_ROLES:
                    return jsonify({'error': 'Direktor faqat Kadrlar, Statistikachi va Ish boshqaruvchiga yoza oladi'}), 403
                recipient_name = rec_user.full_name
                recipient_role = rec_user.role
            else:
                recipient_name = data.get('recipientName')
                recipient_role = data.get('recipientRole')
        except (TypeError, ValueError):
            recipient_id = None

    if sender_role == 'direktor' and not recipient_id:
        return jsonify({'error': 'Direktor umumiy chatga yozolmaydi'}), 403

    msg = ChatMessageModel(
        sender_id=int(sender_id) if sender_id else None,
        sender_name=sender_name,
        sender_role=sender_role,
        sender_branch=data.get('senderBranch', 'chortoq'),
        recipient_id=recipient_id,
        recipient_name=recipient_name,
        recipient_role=recipient_role,
        message=message_text,
        timestamp=datetime.now(timezone(timedelta(hours=5))).strftime('%H:%M'),
        is_announcement=bool(data.get('isAnnouncement', False)),
        attachment_url=data.get('attachmentUrl'),
        attachment_type=data.get('attachmentType'),
        audio_duration=data.get('audioDuration')
    )
    db.session.add(msg)
    db.session.commit()

    if recipient_id:
        broadcast_push_notification(app, {
            'title': f'💬 Shaxsiy xabar: {sender_name}',
            'body': message_text or 'Yangi xabar',
            'icon': '/pwa-192x192.png',
            'url': '/chat',
        }, user_id=recipient_id)
    else:
        broadcast_push_notification(app, {
            'title': f'💬 Umumiy chat: {sender_name}',
            'body': message_text or 'Yangi xabar',
            'icon': '/pwa-192x192.png',
            'url': '/chat',
        }, exclude_roles=['direktor'], exclude_user_id=int(sender_id) if sender_id else None)

    return jsonify({'success': True, 'message': msg.to_dict()})


# -------------------------------------------------------------
# 9. PERSONAL NOTES (SHAXSIY ZAMETKALAR)
# -------------------------------------------------------------

@app.route('/api/notes', methods=['GET'])
def get_personal_notes():
    user_id = request.args.get('userId') or session.get('user_id', 1)
    notes = PersonalNoteModel.query.filter_by(user_id=user_id).order_by(PersonalNoteModel.is_pinned.desc(), PersonalNoteModel.id.desc()).all()
    return jsonify([n.to_dict() for n in notes])


@app.route('/api/notes', methods=['POST'])
def add_personal_note():
    data = request.get_json() or {}
    user_id = data.get('userId') or session.get('user_id', 1)
    note = PersonalNoteModel(
        user_id=user_id,
        title=data.get('title', 'Eslatma'),
        content=data.get('content', ''),
        category=data.get('category', 'ish'),
        color=data.get('color', 'yellow'),
        is_pinned=data.get('isPinned', False),
        is_voice_memo=data.get('isVoiceMemo', False)
    )
    db.session.add(note)
    db.session.commit()
    return jsonify({'success': True, 'note': note.to_dict()})


@app.route('/api/notes/<int:nid>', methods=['DELETE'])
def delete_personal_note(nid):
    note = PersonalNoteModel.query.get(nid)
    if not note:
        return jsonify({'error': 'Zametka topilmadi'}), 404
    db.session.delete(note)
    db.session.commit()
    return jsonify({'success': True})


# -------------------------------------------------------------
# 10. DAILY FACTORY REPORTS (ISH BOSHQARUVCHI VA STATISTIKACHI)
# -------------------------------------------------------------

@app.route('/api/daily-reports', methods=['GET'])
def get_daily_reports():
    building = request.args.get('building')
    date = request.args.get('date')
    query = DailyFactoryReportModel.query
    if building:
        query = query.filter_by(building=building)
    if date:
        query = query.filter_by(date=date)
    reports = query.order_by(DailyFactoryReportModel.id.desc()).all()
    return jsonify([r.to_dict() for r in reports])


@app.route('/api/daily-reports', methods=['POST'])
def submit_daily_report():
    data = request.get_json() or {}

    # Validation: Temperature range checks
    avg_temp = float(data.get('avgTemperature', 22.0))
    if avg_temp < 5.0 or avg_temp > 50.0:
        return jsonify({
            'error': 'INVALID_TEMPERATURE',
            'message': 'Harorat 5°C dan 50°C gacha bo\'lgan me\'yorda kiritilishi shart'
        }), 400

    birds_count = int(data.get('birdsCount', 0))
    if birds_count < 0:
        return jsonify({
            'error': 'INVALID_BIRDS_COUNT',
            'message': 'Parrandalar soni manfiy bo\'lishi mumkin emas'
        }), 400

    mortality_count = int(data.get('mortalityCount', 0))
    if mortality_count < 0 or mortality_count > 10000:
        return jsonify({
            'error': 'INVALID_MORTALITY',
            'message': 'Nobudlar soni haqiqiy diapazonda bo\'lishi kerak'
        }), 400

    report = DailyFactoryReportModel(
        date=data.get('date', datetime.now().strftime('%Y-%m-%d')),
        building=data.get('building', '1-Bino'),
        batch_number=data.get('batchNumber'),
        birds_count=birds_count,
        eggs_collected_total=int(data.get('eggsCollectedTotal', 0)),
        eggs_category_premium=int(data.get('eggsCategoryPremium', 0)),
        eggs_category_first=int(data.get('eggsCategoryFirst', 0)),
        eggs_category_second=int(data.get('eggsCategorySecond', 0)),
        eggs_damaged=int(data.get('eggsDamaged', 0)),
        mortality_count=mortality_count,
        feed_consumed_kg=float(data.get('feedConsumedKg', 0.0)),
        water_consumed_liters=float(data.get('waterConsumedLiters', 0.0)),
        avg_temperature=avg_temp,
        humidity_percent=float(data.get('humidityPercent', 60.0)),
        submitted_by_name=data.get('submittedByName', session.get('full_name', 'Ish boshqaruvchi')),
        submitted_at=datetime.now().strftime('%H:%M:%S'),
        notes=data.get('notes')
    )
    db.session.add(report)
    db.session.commit()
    return jsonify({'success': True, 'report': report.to_dict()}), 201


# -------------------------------------------------------------
# 11. PHOTO REPORTS
# -------------------------------------------------------------

@app.route('/api/photos', methods=['GET'])
def get_photo_reports():
    category = request.args.get('category')
    viewer_role = request.args.get('viewerRole') or session.get('role')
    query = PhotoReportModel.query
    if viewer_role and viewer_role not in ('direktor', 'ish_boshqaruvchi'):
        query = query.filter_by(uploader_role=viewer_role)
    if category:
        query = query.filter_by(category=category)
    photos = query.order_by(PhotoReportModel.id.desc()).all()
    return jsonify([p.to_dict() for p in photos])


@app.route('/api/photos', methods=['POST'])
def add_photo_report():
    data = request.get_json() or {}
    image_url = data.get('imageUrl')
    if not image_url:
        return jsonify({'error': 'MISSING_IMAGE', 'message': 'Rasm manzili yoki base64 majburiy'}), 400

    photo = PhotoReportModel(
        uploader_name=data.get('uploaderName', session.get('full_name', 'Xodim')),
        uploader_role=data.get('uploaderRole', session.get('role', 'slesar')),
        title=data.get('title', 'Foto hisobot'),
        category=data.get('category', 'boshqa'),
        building=data.get('building'),
        image_url=image_url,
        timestamp=datetime.now().strftime('%Y-%m-%d %H:%M'),
        notes=data.get('notes')
    )
    db.session.add(photo)
    db.session.commit()
    return jsonify({'success': True, 'photo': photo.to_dict()}), 201


@app.route('/api/photos/<int:pid>', methods=['DELETE'])
def delete_photo_report(pid):
    photo = PhotoReportModel.query.get(pid)
    if not photo:
        return jsonify({'error': 'Foto hisobot topilmadi'}), 404
    db.session.delete(photo)
    db.session.commit()
    return jsonify({'success': True})


# -------------------------------------------------------------
# 12. SWAGGER / OPENAPI SPECIFICATION & DOCS UI
# -------------------------------------------------------------

@app.route('/api/openapi.json')
def openapi_spec():
    return jsonify({
        "openapi": "3.0.3",
        "info": {
            "title": "Uychi Parranda Industrial Farm Management API",
            "version": "2.0.0",
            "description": "Parrandachilik fabrikasining 5 ta filiali, 12 ta lavozim, davomat, slesar vaqt grafigi, ombor va kunlik sex ko'rsatkichlari uchun rasmiy RESTful API."
        },
        "servers": [{"url": "http://localhost:5000", "description": "Local Python Backend"}],
        "paths": {
            "/api/auth/login": {
                "post": {
                    "summary": "Xodim tizimga kirishi va avtomatik davomat qayd etish",
                    "requestBody": {
                        "content": {
                            "application/json": {
                                "schema": {
                                    "type": "object",
                                    "properties": {
                                        "username": {"type": "string", "example": "slesar1"},
                                        "password": {"type": "string", "example": "123456"}
                                    },
                                    "required": ["username", "password"]
                                }
                            }
                        }
                    },
                    "responses": {"200": {"description": "Muvaffaqiyatli kirish"}}
                }
            },
            "/api/daily-reports": {
                "get": {"summary": "Kunlik sex hisobotlarini olish"},
                "post": {
                    "summary": "Yangi kunlik sex ko'rsatkichlarini topshirish (Validatsiya bilan)",
                    "responses": {"201": {"description": "Hisobot saqlandi"}, "400": {"description": "Noto'g'ri oraliq"}}
                }
            },
            "/api/attendance/check-in": {
                "post": {"summary": "Ishga kelish / o'rinbosar bilan davomat belgilash"}
            },
            "/api/slesar/milestones": {
                "get": {"summary": "Slesar 10 ta texnologik vaqt bosqichlari"}
            },
            "/api/tasks": {
                "get": {"summary": "Topshiriqlar ro'yxati"},
                "post": {"summary": "Yangi topshiriq biriktirish"}
            },
            "/api/inventory": {
                "get": {"summary": "Ombor qoldiqlari (yem, dori, ehtiyot qismlar)"}
            },
            "/api/weights": {
                "get": {"summary": "Parrandalar vazn o'lchovlari"}
            }
        }
    })


@app.route('/api/docs')
def swagger_ui():
    return """
    <!DOCTYPE html>
    <html lang="uz">
    <head>
      <meta charset="utf-8" />
      <title>Uychi Parranda - API Hujjatlari (Swagger)</title>
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui.css" />
    </head>
    <body style="margin: 0; background: #0f172a;">
      <div id="swagger-ui"></div>
      <script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
      <script>
        window.onload = () => {
          window.ui = SwaggerUIBundle({
            url: '/api/openapi.json',
            dom_id: '#swagger-ui',
            deepLinking: true,
            presets: [SwaggerUIBundle.presets.apis],
          });
        };
      </script>
    </body>
    </html>
    """

# -------------------------------------------------------------
# 13. WEB PUSH NOTIFICATIONS (VAPID + Service Worker)
# -------------------------------------------------------------

@app.route('/api/push/vapid-public-key', methods=['GET'])
@app.route('/api/notifications/vapid-public-key', methods=['GET'])
def get_vapid_public_key():
    return jsonify({
        'publicKey': Config.VAPID_PUBLIC_KEY
    })


@app.route('/api/push/subscribe', methods=['POST'])
@app.route('/api/notifications/subscribe', methods=['POST'])
def subscribe_push():
    data = request.get_json() or {}
    endpoint = data.get('endpoint')
    keys = data.get('keys') or {}
    p256dh = keys.get('p256dh')
    auth = keys.get('auth')

    if not endpoint or not p256dh or not auth:
        return jsonify({'error': 'Subscription ma\'lumotlari to\'liq emas'}), 400

    username = data.get('username') or session.get('username')
    role = data.get('role') or session.get('role')
    user_id = data.get('userId') or session.get('user_id')

    # Upsert subscription
    sub = PushSubscriptionModel.query.filter_by(endpoint=endpoint).first()
    if not sub:
        sub = PushSubscriptionModel(
            endpoint=endpoint,
            p256dh=p256dh,
            auth=auth,
            username=username,
            role=role,
            user_id=user_id,
            user_agent=request.headers.get('User-Agent', '')[:250]
        )
        db.session.add(sub)
    else:
        sub.p256dh = p256dh
        sub.auth = auth
        if username:
            sub.username = username
        if role:
            sub.role = role
        if user_id:
            sub.user_id = user_id
        sub.last_used_at = datetime.utcnow()

    db.session.commit()
    return jsonify({'success': True, 'message': 'Push subscription saqlandi'})


@app.route('/api/push/send-test', methods=['POST'])
@app.route('/api/notifications/test', methods=['POST', 'GET'])
def send_test_push():
    data = request.get_json() if request.is_json else {}
    if not data:
        data = request.args.to_dict()

    role = data.get('role')
    title = data.get('title', '🔔 Test Ogohlantirish')
    body = data.get('body', 'Web Push tizimi to\'liq sozlandi va backgroundda ishlamoqda!')
    url = data.get('url', '/')

    res = broadcast_push_notification(
        app,
        payload_dict={
            'title': title,
            'body': body,
            'icon': '/pwa-192x192.png',
            'url': url
        },
        role=role
    )
    return jsonify({
        'success': True,
        'result': res,
        'sentCount': res.get('sentCount', 0),
        'totalSubscribers': res.get('totalSubscribers', 0)
    })


@app.route('/api/push/broadcast', methods=['POST'])
def api_broadcast_push():
    data = request.get_json() or {}
    title = data.get('title')
    body = data.get('body')
    role = data.get('role')
    user_id = data.get('userId')
    url = data.get('url', '/')

    if not title or not body:
        return jsonify({'error': 'Title va body talab qilinadi'}), 400

    res = broadcast_push_notification(
        app,
        payload_dict={
            'title': title,
            'body': body,
            'icon': '/pwa-192x192.png',
            'url': url
        },
        role=role,
        user_id=user_id
    )
    return jsonify({'success': True, 'result': res})


# -------------------------------------------------------------
# 13. ANDROID NATIVE FCM TOKEN REGISTRATION
# -------------------------------------------------------------

@app.route('/api/fcm/register', methods=['POST'])
def api_fcm_register():
    """
    Android Native ilovadan olingan FCM tokenini xavfsiz saqlash yoki yangilash.
    XAVFSIZLIK: Foydalanuvchi session orqali yoki to'g'ri login/parol (yoki auth header)
    orqali tasdiqlangan bo'lishi SHART. Ixtiyoriy boshqa xodim nomidan token qo'shish qat'iyan taqiqlangan.
    """
    data = request.get_json() or {}
    token = data.get('token')
    if not token:
        return jsonify({'error': 'token majburiy'}), 400

    authenticated_user = None

    # 1. Sessiya orqali tekshirish
    if session.get('user_id'):
        authenticated_user = User.query.get(session.get('user_id'))

    # 2. To'g'ridan-to'g'ri Android API orqali login/parol bilan autentifikatsiya
    if not authenticated_user:
        username = data.get('username')
        password = data.get('password')
        if username and password:
            candidate = User.query.filter_by(username=username).first()
            if candidate and candidate.check_password(password):
                authenticated_user = candidate

    if not authenticated_user:
        return jsonify({
            'error': 'Avtorizatsiyadan o\'tilmagan. Tokenni ro\'yxatdan o\'tkazish uchun to\'g\'ri login va parol talab qilinadi.'
        }), 401

    device_name = data.get('deviceName', 'Android Device')

    # Agar token avval mavjud bo'lsa, uni faqat tasdiqlangan foydalanuvchiga yangilash
    existing = FCMDeviceTokenModel.query.filter_by(token=token).first()
    if existing:
        existing.user_id = authenticated_user.id
        existing.username = authenticated_user.username
        existing.role = authenticated_user.role
        existing.device_name = device_name
        existing.last_updated_at = datetime.utcnow()
    else:
        new_device = FCMDeviceTokenModel(
            user_id=authenticated_user.id,
            username=authenticated_user.username,
            role=authenticated_user.role,
            token=token,
            device_name=device_name
        )
        db.session.add(new_device)

    db.session.commit()
    return jsonify({
        'success': True,
        'message': f'FCM token muvaffaqiyatli saqlandi ({authenticated_user.full_name})',
        'user': authenticated_user.to_dict()
    })


@app.route('/api/fcm/unregister', methods=['POST'])
def api_fcm_unregister():
    """
    Foydalanuvchi logout bo'lganda qurilma tokenini o'chirish.
    XAVFSIZLIK: Boshqa foydalanuvchining tokenini o'chirib yuborishning oldi olinadi.
    """
    data = request.get_json() or {}
    token = data.get('token')
    if not token:
        return jsonify({'error': 'token majburiy'}), 400

    authenticated_user_id = session.get('user_id')

    # Agar login/parol berilgan bo'lsa
    if not authenticated_user_id:
        username = data.get('username')
        password = data.get('password')
        if username and password:
            user = User.query.filter_by(username=username).first()
            if user and user.check_password(password):
                authenticated_user_id = user.id

    existing = FCMDeviceTokenModel.query.filter_by(token=token).first()
    if existing:
        # Agar autentifikatsiya bo'lsa va token boshqa kishiniki bo'lsa, ruxsat bermaslik
        if authenticated_user_id and existing.user_id and existing.user_id != authenticated_user_id:
            return jsonify({'error': 'Ushbu tokenni o\'chirish uchun ruxsat yo\'q'}), 403

        db.session.delete(existing)
        db.session.commit()
        return jsonify({'success': True, 'message': 'FCM token tizimdan o\'chirildi'})

    return jsonify({'success': True, 'message': 'Token topilmadi'})


# -------------------------------------------------------------
# 14. AI VOICE REPORTING & ANALYST (GOOGLE GEMINI)
# -------------------------------------------------------------

@app.route('/api/ai/voice-report', methods=['POST'])
def api_ai_voice_report():
    audio_file = request.files.get('file') or request.files.get('audio')
    if not audio_file:
        return jsonify({'error': 'Audio fayl yuborilmadi'}), 400

    role = request.form.get('role') or session.get('role') or 'slesar'
    user_id = int(request.form.get('userId') or session.get('user_id') or 1)
    user_name = request.form.get('userName') or session.get('full_name') or 'Xodim'
    auto_confirm = request.form.get('autoConfirm', 'false').lower() == 'true'

    try:
        from ai_service import analyze_voice_audio, execute_voice_action
        audio_bytes = audio_file.read()
        result = analyze_voice_audio(audio_file.filename or 'voice.m4a', audio_bytes, role)
        transcript = result.get('transcript', '')
        if not transcript:
            return jsonify({'error': 'Ovoz aniqlanmadi, qayta urinib ko\'ring'}), 400

        extracted = result['extracted']
        saved_result = None
        if auto_confirm:
            saved_result = execute_voice_action(app, user_id, role, user_name, extracted)

        return jsonify({
            'success': True,
            'transcript': transcript,
            'extracted': extracted,
            'saved': saved_result,
        })
    except ValueError as ve:
        return jsonify({'error': str(ve)}), 503
    except Exception as e:
        app.logger.error(f"AI voice-report error: {e}")
        return jsonify({'error': f'Ovozni tahlil qilishda xatolik: {e}'}), 500


@app.route('/api/ai/voice-confirm', methods=['POST'])
def api_ai_voice_confirm():
    data = request.get_json() or {}
    role = data.get('role') or session.get('role') or 'slesar'
    user_id = int(data.get('userId') or session.get('user_id') or 1)
    user_name = data.get('userName') or session.get('full_name') or 'Xodim'
    extracted = data.get('extracted') or data

    try:
        from ai_service import execute_voice_action
        result = execute_voice_action(app, user_id, role, user_name, extracted)
        return jsonify({'success': True, 'result': result})
    except Exception as e:
        app.logger.error(f"AI voice-confirm error: {e}")
        return jsonify({'error': f'Saqlashda xatolik: {e}'}), 500


@app.route('/api/ai/ask', methods=['POST'])
def api_ai_ask():
    data = request.get_json() or {}
    question = (data.get('question') or '').strip()
    if not question:
        return jsonify({'error': 'Savol matni majburiy'}), 400

    role = data.get('role') or session.get('role') or 'slesar'
    user_id = int(data.get('userId') or session.get('user_id') or 1)
    user_name = data.get('userName') or session.get('full_name') or 'Xodim'

    try:
        from ai_service import ask_farm_ai_analyst
        answer = ask_farm_ai_analyst(question, role, user_name, user_id=user_id)
        return jsonify({'success': True, 'answer': answer})
    except ValueError as ve:
        return jsonify({'error': str(ve)}), 503
    except Exception as e:
        app.logger.error(f"AI ask error: {e}")
        return jsonify({'error': f'AI tahlilda xatolik: {e}'}), 500


# -------------------------------------------------------------
# TUXUMCHI (@tuxumchi) FLEYKA-BASED EGG OPERATIONS ROUTES
# -------------------------------------------------------------

def _uz_today_str():
    uz_tz = timezone(timedelta(hours=5))
    return datetime.now(uz_tz).strftime('%Y-%m-%d')


@app.route('/api/tuxum/summary', methods=['GET'])
def api_tuxum_summary():
    target_date = (request.args.get('date') or _uz_today_str()).strip()
    try:
        dt = datetime.strptime(target_date, '%Y-%m-%d')
    except ValueError:
        target_date = _uz_today_str()
        dt = datetime.strptime(target_date, '%Y-%m-%d')

    yesterday_date = (dt - timedelta(days=1)).strftime('%Y-%m-%d')

    plan = TuxumDispatchPlanModel.query.filter_by(date=target_date).first()
    today_records = TuxumCoopRecordModel.query.filter_by(date=target_date).order_by(TuxumCoopRecordModel.coop_name.asc()).all()
    yesterday_records = TuxumCoopRecordModel.query.filter_by(date=yesterday_date).all()
    yesterday_by_coop = {r.coop_name: round(r.remaining_fleyka, 2) for r in yesterday_records}

    # Totals across all coops for today
    if today_records:
        total_yesterday = round(sum(r.yesterday_remaining_fleyka for r in today_records), 2)
    else:
        total_yesterday = round(sum(yesterday_by_coop.values()), 2)

    total_women = round(sum(r.women_counted_fleyka for r in today_records), 2)
    total_dispatched = round(sum(r.dispatched_fleyka for r in today_records), 2)
    total_remaining = round(sum(r.remaining_fleyka for r in today_records), 2)
    total_broken = round(sum(r.broken_fleyka for r in today_records), 2)
    total_calculated = round(sum(r.calculated_total_fleyka for r in today_records), 2)
    total_diff = round(total_calculated - total_women, 2)
    if abs(total_diff) < 0.01:
        total_diff = 0.0

    weight_history = TuxumWeightRecordModel.query.order_by(TuxumWeightRecordModel.created_at.desc()).limit(20).all()
    days_since_last_weight = 999
    if weight_history:
        try:
            last_dt = datetime.strptime(weight_history[0].date, '%Y-%m-%d').date()
            today_dt = datetime.strptime(_uz_today_str(), '%Y-%m-%d').date()
            days_since_last_weight = max(0, (today_dt - last_dt).days)
        except Exception:
            days_since_last_weight = 999

    return jsonify({
        'date': target_date,
        'plan': plan.to_dict() if plan else None,
        'records': [r.to_dict() for r in today_records],
        'yesterdayByCoop': yesterday_by_coop,
        'totals': {
            'yesterdayRemainingFleyka': total_yesterday,
            'womenCountedFleyka': total_women,
            'dispatchedFleyka': total_dispatched,
            'remainingFleyka': total_remaining,
            'brokenFleyka': total_broken,
            'calculatedTotalFleyka': total_calculated,
            'diffFleyka': total_diff,
            'diffDona': round(total_diff * 30),
        },
        'weightHistory': [w.to_dict() for w in weight_history],
        'daysSinceLastWeight': days_since_last_weight,
        'weightReminderDue': days_since_last_weight >= 2,
    })


@app.route('/api/tuxum/plan', methods=['POST'])
def api_tuxum_plan():
    data = request.get_json() or {}
    try:
        target_fleyka = float(data.get('targetFleyka', 0))
    except (TypeError, ValueError):
        return jsonify({'error': 'Fleyka miqdori noto‘g‘ri kiritildi'}), 400

    if target_fleyka < 0:
        return jsonify({'error': 'Fleyka miqdori manfiy bo‘lmasligi kerak'}), 400

    target_date = (data.get('date') or _uz_today_str()).strip()
    assigned_by = (data.get('assignedByName') or session.get('full_name') or 'Ish boshqaruvchi').strip()
    notes = (data.get('notes') or '').strip() or None

    plan = TuxumDispatchPlanModel.query.filter_by(date=target_date).first()
    if plan:
        plan.target_fleyka = round(target_fleyka, 2)
        plan.assigned_by_name = assigned_by
        plan.notes = notes
    else:
        plan = TuxumDispatchPlanModel(
            date=target_date,
            target_fleyka=round(target_fleyka, 2),
            assigned_by_name=assigned_by,
            notes=notes,
        )
        db.session.add(plan)

    db.session.commit()

    payload = {
        'title': '🥚 Bugungi Tuxum Jo‘natish Rejasi',
        'body': f'{assigned_by}: Bugun {round(target_fleyka, 2)} fleyka ({round(target_fleyka * 30)} dona) tuxum jo‘natilishi kerak.',
        'icon': '/pwa-192x192.png',
        'url': '/',
    }
    broadcast_push_notification(app, payload, role='tuxumchi')

    return jsonify({'success': True, 'plan': plan.to_dict()}), 201


@app.route('/api/tuxum/coop-record', methods=['POST'])
def api_tuxum_coop_record():
    data = request.get_json() or {}
    coop_name = (data.get('coopName') or '').strip()
    if not coop_name:
        return jsonify({'error': 'Sex nomi kiritilishi shart (masalan: 1-sex)'}), 400

    target_date = (data.get('date') or _uz_today_str()).strip()
    submitted_by = (data.get('submittedByName') or session.get('full_name') or 'Tuxumchi').strip()

    try:
        yesterday_rem = float(data.get('yesterdayRemainingFleyka', 0) or 0)
        women_counted = float(data.get('womenCountedFleyka', 0) or 0)
        dispatched = float(data.get('dispatchedFleyka', 0) or 0)
        remaining = float(data.get('remainingFleyka', 0) or 0)
        broken = float(data.get('brokenFleyka', 0) or 0)
    except (TypeError, ValueError):
        return jsonify({'error': 'Fleyka qiymatlari raqam bo‘lishi kerak'}), 400

    calculated_total = round(dispatched + remaining + broken, 2)
    diff_fleyka = round(calculated_total - women_counted, 2)
    if abs(diff_fleyka) < 0.01:
        diff_fleyka = 0.0

    uz_tz = timezone(timedelta(hours=5))
    now_str = datetime.now(uz_tz).strftime('%H:%M')

    rec = TuxumCoopRecordModel.query.filter_by(date=target_date, coop_name=coop_name).first()
    if rec:
        rec.yesterday_remaining_fleyka = round(yesterday_rem, 2)
        rec.women_counted_fleyka = round(women_counted, 2)
        rec.dispatched_fleyka = round(dispatched, 2)
        rec.remaining_fleyka = round(remaining, 2)
        rec.broken_fleyka = round(broken, 2)
        rec.calculated_total_fleyka = calculated_total
        rec.diff_fleyka = diff_fleyka
        rec.submitted_by_name = submitted_by
        rec.updated_at = now_str
    else:
        rec = TuxumCoopRecordModel(
            date=target_date,
            coop_name=coop_name,
            yesterday_remaining_fleyka=round(yesterday_rem, 2),
            women_counted_fleyka=round(women_counted, 2),
            dispatched_fleyka=round(dispatched, 2),
            remaining_fleyka=round(remaining, 2),
            broken_fleyka=round(broken, 2),
            calculated_total_fleyka=calculated_total,
            diff_fleyka=diff_fleyka,
            submitted_by_name=submitted_by,
            updated_at=now_str,
        )
        db.session.add(rec)

    db.session.commit()

    if diff_fleyka == 0.0:
        status_text = "TO‘G‘RI CHIQDI (0 fleyka farq)"
    else:
        sign = '+' if diff_fleyka > 0 else ''
        status_text = f"FARQ BOR: {sign}{diff_fleyka} fleyka ({sign}{round(diff_fleyka * 30)} dona)"

    payload = {
        'title': f'🥚 {coop_name} Tuxum Hisoboti',
        'body': f'{submitted_by}: Ayollar {women_counted} fl, Hisob {calculated_total} fl — {status_text}',
        'icon': '/pwa-192x192.png',
        'url': '/',
    }
    broadcast_push_notification(app, payload, role='ish_boshqaruvchi')
    broadcast_push_notification(app, payload, role='direktor')

    return jsonify({'success': True, 'record': rec.to_dict()}), 201


@app.route('/api/tuxum/weight', methods=['POST'])
def api_tuxum_weight():
    data = request.get_json() or {}
    coop_name = (data.get('coopName') or 'Umumiy').strip()
    egg_type = (data.get('eggType') or 'oddiy').strip()
    target_date = (data.get('date') or _uz_today_str()).strip()
    measured_by = (data.get('measuredByName') or session.get('full_name') or 'Tuxumchi').strip()
    photo_url = data.get('photoUrl') or None
    notes = (data.get('notes') or '').strip() or None

    batch_kg = data.get('batchKg')
    batch_fleyka_count = data.get('batchFleykaCount', 10)
    avg_grams = data.get('avgEggGrams')
    fleyka_kg = data.get('fleykaKg')

    try:
        fleyka_count_val = float(batch_fleyka_count) if (batch_fleyka_count is not None and str(batch_fleyka_count).strip() != '') else 10.0
        if fleyka_count_val <= 0:
            fleyka_count_val = 10.0

        if batch_kg is not None and str(batch_kg).strip() != '':
            batch_kg_val = float(batch_kg)
            fleyka_kg_val = round(batch_kg_val / fleyka_count_val, 2)
            avg_grams_val = round((batch_kg_val * 1000.0) / (fleyka_count_val * 30.0), 1)
        elif fleyka_kg is not None and str(fleyka_kg).strip() != '':
            fleyka_kg_val = float(fleyka_kg)
            batch_kg_val = round(fleyka_kg_val * fleyka_count_val, 2)
            avg_grams_val = round((fleyka_kg_val * 1000.0) / 30.0, 1)
        elif avg_grams is not None and str(avg_grams).strip() != '':
            avg_grams_val = float(avg_grams)
            fleyka_kg_val = round((avg_grams_val * 30.0) / 1000.0, 2)
            batch_kg_val = round(fleyka_kg_val * fleyka_count_val, 2)
        else:
            return jsonify({'error': 'Tarozi og‘irligini (kg) kiriting'}), 400
    except (TypeError, ValueError):
        return jsonify({'error': 'Vazn qiymati noto‘g‘ri'}), 400

    rec = TuxumWeightRecordModel(
        date=target_date,
        coop_name=coop_name,
        egg_type=egg_type,
        batch_fleyka_count=round(fleyka_count_val, 2),
        batch_kg=round(batch_kg_val, 2),
        avg_egg_grams=round(avg_grams_val, 1),
        fleyka_kg=round(fleyka_kg_val, 2),
        photo_url=photo_url,
        measured_by_name=measured_by,
        notes=notes,
    )
    db.session.add(rec)
    db.session.commit()

    type_label = 'Katta tuxumlar (alohida)' if egg_type == 'katta' else f'Oddiy ({round(fleyka_count_val, 2)} fleyka)'
    payload = {
        'title': f'⚖️ Tuxum Vazni ({coop_name} • {type_label})',
        'body': f'{measured_by}: {rec.batch_kg} kg ({rec.batch_fleyka_count} fl) | 1 fl = {rec.fleyka_kg} kg | 1 dona = {rec.avg_egg_grams} g',
        'icon': '/pwa-192x192.png',
        'url': '/',
    }
    broadcast_push_notification(app, payload, role='ish_boshqaruvchi')
    broadcast_push_notification(app, payload, role='direktor')

    return jsonify({'success': True, 'weight': rec.to_dict()}), 201


@app.route('/api/health')
def api_health():
    return jsonify({
        'status': 'online',
        'message': 'Uychi Parranda Python API Server is active.',
        'endpoints': [
            '/api/auth/login',
            '/api/auth/users',
            '/api/branches',
            '/api/attendance',
            '/api/slesar/milestones',
            '/api/tasks',
            '/api/inventory',
            '/api/weights',
            '/api/chat',
            '/api/notes',
            '/api/photos',
            '/api/daily-reports',
            '/api/push/vapid-public-key'
        ]
    })


@app.route('/')
def index():
    return jsonify({
        'status': 'online',
        'app': 'Uychi Parranda API Server',
        'client': 'React Native (Expo) Mobile App',
        'health': '/api/health'
    })


if __name__ == '__main__':
    port = Config.PORT
    app.run(host='0.0.0.0', port=port, debug=(Config.FLASK_ENV == 'development'))
