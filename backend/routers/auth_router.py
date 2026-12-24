from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from backend.auth import (
    hash_password,
    verify_password,
    create_access_token,
    get_current_user,
)
from backend.database import get_db
from backend.models import User
from backend.schemas import (
    UserRegister,
    UserLogin,
    UserPasswordChange,
    UserProfileUpdate,
    UserOut,
    TokenOut,
)
from backend.services.therion_order_service import get_default_therion_creds

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/register", response_model=TokenOut, status_code=status.HTTP_201_CREATED)
def register(payload: UserRegister, db: Session = Depends(get_db)):
    existing = db.query(User).filter(User.email == payload.email.lower().strip()).first()
    if existing:
        raise HTTPException(status_code=400, detail="Ese correo ya está registrado.")

    user = User(
        email=payload.email.lower().strip(),
        password_hash=hash_password(payload.password),
        full_name=payload.full_name.strip(),
        agent_code=payload.agent_code.strip() or "0000",
        branch=payload.branch.strip().upper() or "TIJUANA",
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = create_access_token(user.id, user.email)
    return TokenOut(access_token=token, user=UserOut.model_validate(user))


@router.post("/login", response_model=TokenOut)
def login(payload: UserLogin, db: Session = Depends(get_db)):
    ident = payload.email.lower().strip()
    user = db.query(User).filter(User.email == ident).first()
    therion_u, therion_p = get_default_therion_creds()

    # Permitir acceso unificado con el usuario de Therion para la cuenta principal
    if not user and therion_u and ident == therion_u.lower().strip():
        user = db.query(User).filter(User.can_sync_erp == True).first()

    if not user:
        raise HTTPException(status_code=401, detail="Usuario o contraseña incorrectos.")

    pwd_ok = verify_password(payload.password, user.password_hash)
    if not pwd_ok and user.can_sync_erp and therion_p and payload.password == therion_p:
        pwd_ok = True

    if not pwd_ok:
        raise HTTPException(status_code=401, detail="Usuario o contraseña incorrectos.")

    token = create_access_token(user.id, user.email)
    return TokenOut(access_token=token, user=UserOut.model_validate(user))


@router.post("/change-password")
def change_password(
    payload: UserPasswordChange,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _, therion_p = get_default_therion_creds()
    curr_ok = verify_password(payload.current_password, current_user.password_hash)
    if not curr_ok and current_user.can_sync_erp and therion_p and payload.current_password == therion_p:
        curr_ok = True
    if not curr_ok:
        raise HTTPException(status_code=400, detail="La contraseña actual es incorrecta.")
    current_user.password_hash = hash_password(payload.new_password)
    db.commit()
    return {"ok": True}


@router.get("/me", response_model=UserOut)
def me(current_user: User = Depends(get_current_user)):
    return UserOut.model_validate(current_user)


@router.patch("/profile", response_model=UserOut)
def update_profile(
    payload: UserProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.full_name is not None:
        current_user.full_name = payload.full_name.strip()
    if payload.agent_code is not None:
        current_user.agent_code = payload.agent_code.strip()
    if payload.branch is not None:
        current_user.branch = payload.branch.strip().upper()
    if payload.timezone is not None:
        current_user.timezone = payload.timezone.strip()
    db.commit()
    db.refresh(current_user)
    return UserOut.model_validate(current_user)
