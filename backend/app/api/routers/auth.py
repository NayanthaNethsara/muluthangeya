from fastapi import APIRouter, Depends

from app.api.dependencies import get_auth_service, require_sender_auth
from app.schemas import AuthUserResponse, LoginRequest, LoginResponse
from app.services import AuthService

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/login", response_model=LoginResponse)
async def login(
    payload: LoginRequest,
    auth_service: AuthService = Depends(get_auth_service),
) -> LoginResponse:
    return auth_service.authenticate(payload.username, payload.password)


@router.get("/me", response_model=AuthUserResponse)
async def read_current_user(
    username: str = Depends(require_sender_auth),
) -> AuthUserResponse:
    return AuthUserResponse(username=username)
