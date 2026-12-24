from fastapi import APIRouter, Depends
from backend.auth import get_current_user
from backend.models import User
from backend.services.catalog_service import get_prices_payload

router = APIRouter(prefix="/api/prices", tags=["prices"])


@router.get("")
def get_prices(current_user: User = Depends(get_current_user)):
    return get_prices_payload()
