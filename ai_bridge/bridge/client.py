"""
Bridge Client - HTTP client to communicate with Smart Attendance Backend.
All attendance records and employee data are synchronized through this client.
"""
import httpx
from datetime import datetime


class BridgeClient:
    def __init__(self, base_url: str, api_key: str):
        self.base_url = base_url.rstrip("/")
        self.headers = {
            "X-Bridge-Key": api_key,
            "Content-Type": "application/json"
        }

    def _get_alt_base_url(self) -> str | None:
        if ":5050" in self.base_url:
            return self.base_url.replace(":5050", ":5000")
        if ":5000" in self.base_url:
            return self.base_url.replace(":5000", ":5050")
        return None

    async def _request(self, method: str, path: str, timeout: float = 5.0, **kwargs):
        async with httpx.AsyncClient() as client:
            try:
                return await client.request(method, f"{self.base_url}{path}", headers=self.headers, timeout=timeout, **kwargs)
            except httpx.ConnectError:
                alt = self._get_alt_base_url()
                if not alt:
                    raise
                r = await client.request(method, f"{alt}{path}", headers=self.headers, timeout=timeout, **kwargs)
                print(f"[BridgeClient] Auto-switched backend URL from {self.base_url} to {alt}")
                self.base_url = alt
                return r

    async def get_employee(self, employee_id: str) -> dict:
        """Get employee data + active shift from Smart Attendance backend."""
        r = await self._request("GET", f"/api/bridge/employee/{employee_id}", timeout=5.0)
        r.raise_for_status()
        return r.json().get("data", {})

    async def post_checkin(self, record: dict) -> dict:
        """Post an attendance check-in/out record from CCTV recognition."""
        r = await self._request("POST", "/api/bridge/checkin", json=record, timeout=5.0)
        r.raise_for_status()
        return r.json()

    async def post_face_event(self, event: dict) -> dict:
        """Post a raw face event log (for audit trail)."""
        r = await self._request("POST", "/api/bridge/face-event", json=event, timeout=5.0)
        r.raise_for_status()
        return r.json()

    async def post_unknown_alert(self, payload: dict) -> dict:
        """Post an unknown face alert to the backend."""
        r = await self._request("POST", "/api/bridge/alert/unknown", json=payload, timeout=5.0)
        r.raise_for_status()
        return r.json()

    async def save_enrollment(self, payload: dict) -> dict:
        """Save face embedding from enrollment to the DB."""
        r = await self._request("POST", "/api/bridge/enrollment/save", json=payload, timeout=5.0)
        r.raise_for_status()
        return r.json()

    async def get_all_embeddings(self) -> list:
        """Get all employees that have face embeddings enrolled."""
        r = await self._request("GET", "/api/bridge/embeddings", timeout=10.0)
        r.raise_for_status()
        return r.json().get("data", [])

    async def get_cameras(self) -> list:
        """Get all active cameras from Smart Attendance frontend/DB."""
        try:
            r = await self._request("GET", "/api/bridge/cameras", timeout=5.0)
            if r.status_code == 200:
                return r.json().get("data", [])
            return []
        except Exception:
            return []

    async def broadcast_event(self, event: dict):
        """Broadcast a real-time event to the backend (for WebSocket relay)."""
        try:
            await self._request("POST", "/api/bridge/event/broadcast", json=event, timeout=3.0)
        except Exception as e:
            print(f"[BridgeClient] Broadcast error (non-fatal): {e}")

    async def health_check(self) -> bool:
        """Check if the Smart Attendance backend is reachable."""
        try:
            r = await self._request("GET", "/api/bridge/health", timeout=3.0)
            return r.status_code == 200
        except:
            return False
