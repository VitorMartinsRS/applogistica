import os
import unittest
from unittest.mock import patch

import main


class FakeService:
    def __init__(self):
        self.created_client = None

    def listar_clientes(self):
        return [{"id": "client-1", "nome": "Teste", "cidade": "Recife"}]

    def listar_visitas(self):
        return [{"id": "visit-1", "cliente": "Teste", "concluida": False}]

    def obter_mapa_ultimas_visitas(self):
        return {"Teste": "2026-11-25"}

    def cadastrar_cliente(self, **client):
        self.created_client = client
        return "new-client"

    @staticmethod
    def hoje_iso():
        return "2026-11-26"


class ApiAuthenticationTests(unittest.TestCase):
    def setUp(self):
        main.app.config.update(TESTING=True)
        self.client = main.app.test_client()

    def test_api_requires_a_bearer_token(self):
        with patch.dict(os.environ, {"AUTHORIZED_EMAILS": "rep.renatosilva.vendas@gmail.com"}):
            response = self.client.get("/api/state")
        self.assertEqual(response.status_code, 401)

    def test_api_requires_an_email_allowlist(self):
        with patch.dict(os.environ, {"AUTHORIZED_EMAILS": ""}, clear=False):
            response = self.client.get("/api/state")
        self.assertEqual(response.status_code, 503)

    def test_api_rejects_non_google_firebase_sessions(self):
        with (
            patch.dict(os.environ, {"AUTHORIZED_EMAILS": "rep.renatosilva.vendas@gmail.com"}),
            patch.object(main.auth, "verify_id_token", return_value={
                "firebase": {"sign_in_provider": "anonymous"},
            }),
            patch.object(main, "get_firebase_app", return_value=object()),
        ):
            response = self.client.get("/api/state", headers={"Authorization": "Bearer token"})
        self.assertEqual(response.status_code, 403)

    def test_only_allowlisted_verified_google_account_receives_initial_state(self):
        with (
            patch.dict(os.environ, {"AUTHORIZED_EMAILS": "rep.renatosilva.vendas@gmail.com"}),
            patch.object(main.auth, "verify_id_token", return_value={
                "firebase": {"sign_in_provider": "google.com"},
                "email": "rep.renatosilva.vendas@gmail.com",
                "email_verified": True,
            }),
            patch.object(main, "get_firebase_app", return_value=object()),
            patch.object(main, "get_service", return_value=FakeService()),
        ):
            response = self.client.get("/api/state", headers={"Authorization": "Bearer token"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json(), {
            "clients": [{"id": "client-1", "nome": "Teste", "cidade": "Recife"}],
            "visits": [{"id": "visit-1", "cliente": "Teste", "concluida": False}],
            "lastVisits": {"Teste": "2026-11-25"},
        })

    def test_non_allowlisted_google_account_is_rejected(self):
        with (
            patch.dict(os.environ, {"AUTHORIZED_EMAILS": "rep.renatosilva.vendas@gmail.com"}),
            patch.object(main.auth, "verify_id_token", return_value={
                "firebase": {"sign_in_provider": "google.com"},
                "email": "other@example.com",
                "email_verified": True,
            }),
            patch.object(main, "get_firebase_app", return_value=object()),
        ):
            response = self.client.get("/api/state", headers={"Authorization": "Bearer token"})
        self.assertEqual(response.status_code, 403)

    def test_authorized_google_account_can_persist_a_client(self):
        service = FakeService()
        with (
            patch.dict(os.environ, {"AUTHORIZED_EMAILS": "rep.renatosilva.vendas@gmail.com"}),
            patch.object(main.auth, "verify_id_token", return_value={
                "firebase": {"sign_in_provider": "google.com"},
                "email": "rep.renatosilva.vendas@gmail.com",
                "email_verified": True,
            }),
            patch.object(main, "get_firebase_app", return_value=object()),
            patch.object(main, "get_service", return_value=service),
        ):
            response = self.client.post(
                "/api/clientes",
                headers={"Authorization": "Bearer token"},
                json={
                    "nome": "Cliente",
                    "cidade": "Recife",
                    "empresa": "Bardahl",
                    "telefones": ["81999990000"],
                },
            )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.get_json()["id"], "new-client")
        self.assertEqual(service.created_client["cidade"], "Recife")


if __name__ == "__main__":
    unittest.main()
