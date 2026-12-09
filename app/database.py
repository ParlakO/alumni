import os
from sqlalchemy import create_engine, Column, Integer, String, ForeignKey, UniqueConstraint, func, text
from sqlalchemy.orm import declarative_base, sessionmaker, relationship

# Database URL: default to SQLite locally, PostgreSQL on Render/CI via DATABASE_URL
_raw_database_url = os.environ.get("DATABASE_URL", "sqlite:///./alumni.db").strip()
if _raw_database_url.startswith("postgres://"):
    DATABASE_URL = _raw_database_url.replace("postgres://", "postgresql://", 1)
else:
    DATABASE_URL = _raw_database_url

# SQLite needs check_same_thread=False; managed Postgres benefits from pool_pre_ping
if DATABASE_URL.startswith("sqlite"):
    engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False})
else:
    engine = create_engine(DATABASE_URL, pool_pre_ping=True)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


class UserRecord(Base):
    """
    SQLAlchemy ORM Model representing the 'users' database table.
    Has a 1:N relationship with JobPostingRecord (hasMany).
    Has a N:M relationship with JobPostingRecord via ApplicationRecord (many-to-many).
    """
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    name = Column(String(100), nullable=False)
    email = Column(String(120), nullable=False)
    department = Column(String(100), nullable=False)
    password_hash = Column(String(255), nullable=False, default="")
    role = Column(String(30), nullable=False, default="graduate")

    # 1:N Relationship (one user -> many job postings)
    jobs = relationship("JobPostingRecord", back_populates="owner", cascade="all, delete-orphan")

    # N:M Relationship via applications join table
    applications = relationship("ApplicationRecord", back_populates="applicant", cascade="all, delete-orphan")
    applied_jobs = relationship("JobPostingRecord", secondary="applications", back_populates="applicants", viewonly=True)

    def to_dict(self, include_jobs: bool = False) -> dict:
        """Serializes user safely. NEVER includes password_hash."""
        data = {
            "id": self.id,
            "name": self.name,
            "email": self.email,
            "department": self.department,
            "role": self.role or "graduate"
        }
        if include_jobs and self.jobs is not None:
            data["jobs"] = [job.to_dict() for job in self.jobs]
        return data


class JobPostingRecord(Base):
    """
    SQLAlchemy ORM Model representing the 'job_postings' database table.
    Belongs to a single UserRecord (belongsTo) with foreign key user_id.
    """
    __tablename__ = "job_postings"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True)
    title = Column(String(120), nullable=False)
    company = Column(String(100), nullable=False)
    city = Column(String(100), nullable=True)
    description = Column(String(500), nullable=True)

    # Relationships
    owner = relationship("UserRecord", back_populates="jobs")
    applications = relationship("ApplicationRecord", back_populates="job_posting", cascade="all, delete-orphan")
    applicants = relationship("UserRecord", secondary="applications", back_populates="applied_jobs", viewonly=True)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "user_id": self.user_id,
            "title": self.title,
            "company": self.company,
            "city": self.city,
            "description": self.description
        }


class ApplicationRecord(Base):
    """
    SQLAlchemy ORM Model representing the 'applications' join table.
    Enforces N:M relationship between users and job_postings.
    Guarantees uniqueness via UNIQUE (user_id, job_posting_id).
    """
    __tablename__ = "applications"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    job_posting_id = Column(Integer, ForeignKey("job_postings.id", ondelete="CASCADE"), nullable=False, index=True)
    status = Column(String(50), nullable=False, default="applied")

    __table_args__ = (
        UniqueConstraint("user_id", "job_posting_id", name="uq_user_job_application"),
    )

    # Relationships
    applicant = relationship("UserRecord", back_populates="applications")
    job_posting = relationship("JobPostingRecord", back_populates="applications")

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "user_id": self.user_id,
            "job_posting_id": self.job_posting_id,
            "status": self.status
        }


def get_db():
    """Dependency for providing a transactional database session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def sync_postgres_sequences() -> None:
    """Syncs PostgreSQL SERIAL sequences after inserting rows with explicit IDs."""
    if engine.dialect.name != "postgresql":
        return
    with engine.begin() as conn:
        for table in ("users", "job_postings", "applications"):
            conn.execute(
                text(
                    f"SELECT setval("
                    f"pg_get_serial_sequence('{table}', 'id'), "
                    f"COALESCE((SELECT MAX(id) FROM {table}), 1), "
                    f"(SELECT COUNT(*) > 0 FROM {table}))"
                )
            )


def _ensure_env_admin(db) -> None:
    """
    Ensures the admin specified by ADMIN_EMAIL (and optional ADMIN_PASSWORD / ADMIN_NAME)
    exists with role='admin' when running on a server.
    """
    from app.auth import hash_password

    admin_email = os.environ.get("ADMIN_EMAIL", "").strip().lower()
    if not admin_email:
        return

    env_password = os.environ.get("ADMIN_PASSWORD", "").strip()
    admin_name = os.environ.get("ADMIN_NAME", "Admin").strip() or "Admin"
    admin_department = os.environ.get("ADMIN_DEPARTMENT", "Yönetim Bilişim Sistemleri").strip() or "Yönetim Bilişim Sistemleri"

    existing = db.query(UserRecord).filter(func.lower(UserRecord.email) == admin_email).first()
    if existing:
        changed = False
        if existing.role != "admin":
            existing.role = "admin"
            changed = True
        if env_password:
            existing.password_hash = hash_password(env_password)
            changed = True
        elif not existing.password_hash:
            existing.password_hash = hash_password("admin123")
            changed = True
        if changed:
            db.commit()
    else:
        db.add(
            UserRecord(
                name=admin_name,
                email=admin_email,
                department=admin_department,
                password_hash=hash_password(env_password or "admin123"),
                role="admin",
            )
        )
        db.commit()


def seed_database():
    """Initializes tables and seeds default records (including admin & graduates with bcrypt passwords)."""
    from sqlalchemy import inspect
    from app.auth import hash_password

    Base.metadata.create_all(bind=engine)

    # Ensure legacy SQLite databases get new auth columns seamlessly if migration hasn't run yet
    inspector = inspect(engine)
    if "users" in inspector.get_table_names():
        existing_cols = {c["name"] for c in inspector.get_columns("users")}
        with engine.begin() as conn:
            if "password_hash" not in existing_cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN password_hash VARCHAR(255) NOT NULL DEFAULT ''"))
            if "role" not in existing_cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN role VARCHAR(30) NOT NULL DEFAULT 'graduate'"))

    with SessionLocal() as db:
        if db.query(UserRecord).count() == 0:
            seed_users = [
                UserRecord(
                    id=1,
                    name="Ada",
                    email="ada@iu.edu.tr",
                    department="Computer Engineering",
                    password_hash=hash_password("secret123"),
                    role="graduate",
                ),
                UserRecord(
                    id=2,
                    name="Can",
                    email="can@iu.edu.tr",
                    department="MIS",
                    password_hash=hash_password("secret123"),
                    role="graduate",
                ),
                UserRecord(
                    id=3,
                    name="Elif",
                    email="elif@iu.edu.tr",
                    department="Data Science",
                    password_hash=hash_password("secret123"),
                    role="graduate",
                ),
                UserRecord(
                    id=4,
                    name="Osman Parlak",
                    email="osman@iu.edu.tr",
                    department="Yönetim Bilişim Sistemleri",
                    password_hash=hash_password("admin123"),
                    role="admin",
                ),
            ]
            db.add_all(seed_users)
            db.commit()

            seed_jobs = [
                JobPostingRecord(id=10, user_id=1, title="Backend Intern", company="Acme", city="Istanbul", description="Backend developer intern"),
                JobPostingRecord(id=11, user_id=1, title="Data Analyst", company="Acme", city="Ankara", description="Data analysis and reporting"),
                JobPostingRecord(id=12, user_id=2, title="QA Tester", company="TechCorp", city="Izmir", description="Manual and automated testing"),
                JobPostingRecord(id=13, user_id=1, title="Junior Developer", company="Acme", city=None, description=None),
            ]
            db.add_all(seed_jobs)
            db.commit()

            seed_applications = [
                ApplicationRecord(id=1, user_id=3, job_posting_id=10, status="applied"),
                ApplicationRecord(id=2, user_id=2, job_posting_id=10, status="applied"),
                ApplicationRecord(id=3, user_id=3, job_posting_id=12, status="interview"),
            ]
            db.add_all(seed_applications)
            db.commit()
        else:
            # Backfill missing password hashes for pre-existing users & ensure an admin exists
            updated = False
            default_grad_hash = None
            for u in db.query(UserRecord).all():
                if not u.password_hash:
                    if default_grad_hash is None:
                        default_grad_hash = hash_password("secret123")
                    u.password_hash = default_grad_hash
                    updated = True
                if not u.role:
                    u.role = "graduate"
                    updated = True
            has_admin = db.query(UserRecord).filter(UserRecord.role == "admin").first() is not None
            if not has_admin:
                admin_user = db.query(UserRecord).filter(UserRecord.email == "osman@iu.edu.tr").first()
                if admin_user:
                    admin_user.role = "admin"
                    admin_user.password_hash = hash_password("admin123")
                else:
                    db.add(UserRecord(
                        name="Osman Parlak",
                        email="osman@iu.edu.tr",
                        department="Yönetim Bilişim Sistemleri",
                        password_hash=hash_password("admin123"),
                        role="admin",
                    ))
                updated = True
            if updated:
                db.commit()

        # Sync PostgreSQL sequences before potential auto-ID inserts
        sync_postgres_sequences()

        # Populate realistic 50-person Istanbul University solidarity showcase (idempotent)
        _seed_community_showcase(db)

        # Sync sequences again before potential ADMIN_EMAIL auto-ID insert
        sync_postgres_sequences()

        # Promote or create admin defined via ADMIN_EMAIL env var
        _ensure_env_admin(db)

    sync_postgres_sequences()


def _seed_community_showcase(db) -> None:
    """
    Ensures the platform has a realistic 50-person Istanbul University alumni & student
    community along with solidarity/mentorship/career listings and sample applications.
    Idempotent: skips any existing email or job title, runs fast with a single bcrypt hash.
    """
    from app.auth import hash_password
    from app.seed_data import COMMUNITY_SHOWCASE_USERS, COMMUNITY_SHOWCASE_JOBS

    existing_emails = {
        row[0].strip().lower()
        for row in db.query(UserRecord.email).all()
        if row and row[0]
    }

    missing_users = [
        (name, email, dept)
        for (name, email, dept) in COMMUNITY_SHOWCASE_USERS
        if email.strip().lower() not in existing_emails
    ]

    if missing_users:
        shared_pw_hash = hash_password("secret123")
        db.add_all(
            [
                UserRecord(
                    name=name,
                    email=email.strip().lower(),
                    department=dept,
                    password_hash=shared_pw_hash,
                    role="graduate",
                )
                for (name, email, dept) in missing_users
            ]
        )
        db.commit()

    # Map emails to IDs for solidarity job postings
    email_to_id = {
        u.email.strip().lower(): u.id
        for u in db.query(UserRecord.id, UserRecord.email).all()
    }
    existing_job_titles = {
        row[0].strip().lower()
        for row in db.query(JobPostingRecord.title).all()
        if row and row[0]
    }

    new_jobs = []
    for owner_email, title, company, city, description in COMMUNITY_SHOWCASE_JOBS:
        if title.strip().lower() in existing_job_titles:
            continue
        owner_id = email_to_id.get(owner_email.strip().lower())
        if owner_id:
            new_jobs.append(
                JobPostingRecord(
                    user_id=owner_id,
                    title=title,
                    company=company,
                    city=city,
                    description=description,
                )
            )

    if new_jobs:
        db.add_all(new_jobs)
        db.commit()

    # Seed realistic solidarity applications if community applications are still minimal
    if db.query(ApplicationRecord).count() < 12:
        existing_pairs = {
            (row[0], row[1])
            for row in db.query(ApplicationRecord.user_id, ApplicationRecord.job_posting_id).all()
        }
        all_jobs = db.query(JobPostingRecord).order_by(JobPostingRecord.id.asc()).all()
        showcase_applicants = [
            email_to_id.get(e)
            for e in (
                "mert.ozturk@iu.edu.tr",
                "furkan.gunes@iu.edu.tr",
                "cansu.bulut@iu.edu.tr",
                "sude.kaya@iu.edu.tr",
                "beyza.kurt@iu.edu.tr",
                "aysenur.korkmaz@iu.edu.tr",
                "nehir.yalcin@iu.edu.tr",
                "batuhan.isik@iu.edu.tr",
                "dilara.ozkan@iu.edu.tr",
                "nisa.altun@iu.edu.tr",
                "gorkem.avci@iu.edu.tr",
                "miray.toprak@iu.edu.tr",
            )
            if email_to_id.get(e)
        ]
        statuses = ["applied", "interview", "accepted", "applied"]
        new_apps = []
        for idx, job in enumerate(all_jobs[:12]):
            if not showcase_applicants:
                break
            uid = showcase_applicants[idx % len(showcase_applicants)]
            if uid != job.user_id and (uid, job.id) not in existing_pairs:
                existing_pairs.add((uid, job.id))
                new_apps.append(
                    ApplicationRecord(
                        user_id=uid,
                        job_posting_id=job.id,
                        status=statuses[idx % len(statuses)],
                    )
                )
        if new_apps:
            db.add_all(new_apps)
            db.commit()
