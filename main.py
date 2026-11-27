import os
from functools import wraps
from threading import Lock

import firebase_admin
from firebase_admin import auth
from flask import Flask, jsonify, request

from backend import EMPRESAS_VALIDAS, RepVendasFirestoreService


PROJECT_ID = os.environ.get("FIREBASE_PROJECT_ID", "repvendasapp")
_firebase_app = None
_firebase_app_lock = Lock()
app = Flask(__name__)


def get_firebase_app():
    global _firebase_app
    with _firebase_app_lock:
        if _firebase_app is None:
            try:
                _firebase_app = firebase_admin.get_app()
            except ValueError:
                _firebase_app = firebase_admin.initialize_app(options={"projectId": PROJECT_ID})
        return _firebase_app


def get_service() -> RepVendasFirestoreService:
    return RepVendasFirestoreService(app_id="RepVendasApp")


def authenticated(handler):
    @wraps(handler)
    def wrapper(*args, **kwargs):
        allowed_emails = {
            email.strip().lower()
            for email in os.environ.get("AUTHORIZED_EMAILS", "").split(",")
            if email.strip()
        }
        if not allowed_emails:
            return jsonify(error="A lista de e-mails autorizados ainda não foi configurada."), 503

        authorization = request.headers.get("Authorization", "")
        scheme, _, token = authorization.partition(" ")
        if scheme.lower() != "bearer" or not token:
            return jsonify(error="Autenticação obrigatória."), 401

        try:
            claims = auth.verify_id_token(token, app=get_firebase_app())
        except auth.CertificateFetchError:
            app.logger.exception("Não foi possível validar o token Firebase.")
            return jsonify(error="Serviço de autenticação temporariamente indisponível."), 503
        except (auth.InvalidIdTokenError, auth.ExpiredIdTokenError):
            return jsonify(error="Sessão inválida ou expirada. Entre novamente."), 401

        firebase_claims = claims.get("firebase")
        if not isinstance(firebase_claims, dict) or firebase_claims.get("sign_in_provider") != "google.com":
            return jsonify(error="Entre com uma conta Google autorizada."), 403

        email = str(claims.get("email", "")).strip().lower()
        if not claims.get("email_verified") or email not in allowed_emails:
            return jsonify(error="Esta conta Google não está autorizada a acessar o RepVendasApp."), 403

        return handler(*args, **kwargs)

    return wrapper


def payload_or_error():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return None, (jsonify(error="Envie um objeto JSON válido."), 400)
    return payload, None


def required_text(payload: dict, key: str) -> str:
    value = payload.get(key)
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"O campo '{key}' é obrigatório.")
    return value.strip()

def optional_text(payload: dict, key: str) -> str:
    value = payload.get(key, "")
    if not isinstance(value, str):
        raise ValueError(f"O campo '{key}' deve ser um texto.")
    return value.strip()


@app.after_request
def disable_caching(response):
    response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/api/health")
def health():
    return jsonify(status="ok", app="RepVendasApp")


@app.get("/api/state")
@authenticated
def get_state():
    service = get_service()
    return jsonify(
        clients=service.listar_clientes(),
        visits=service.listar_visitas(),
        lastVisits=service.obter_mapa_ultimas_visitas(),
    )


@app.post("/api/clientes")
@authenticated
def create_client():
    payload, error = payload_or_error()
    if error:
        return error

    try:
        nome = required_text(payload, "nome")
        cidade = required_text(payload, "cidade")
        empresa = required_text(payload, "empresa")
        if empresa not in EMPRESAS_VALIDAS:
            raise ValueError("Empresa inválida.")

        telefones = payload.get("telefones", [])
        if not isinstance(telefones, list) or not all(isinstance(phone, str) for phone in telefones):
            raise ValueError("A lista de telefones é inválida.")

        documento = optional_text(payload, "documento")
        contato = optional_text(payload, "contato")
        produto = optional_text(payload, "produto")
        preco = optional_text(payload, "preco")
        prazo = optional_text(payload, "prazo")
        service = get_service()
        client_id = service.cadastrar_cliente(
            nome=nome,
            cidade=cidade,
            empresa=empresa,
            documento=documento,
            contato=contato,
            telefones=telefones,
            produto=produto,
            preco=preco,
            prazo=prazo,
        )
        return jsonify(
            id=client_id,
            nome=nome,
            cidade=cidade,
            empresa=empresa,
            documento=documento,
            contato=contato,
            telefone=telefones[0].strip() if telefones else "",
            telefones=telefones,
            produto=produto,
            preco=preco,
            prazo=prazo,
            dataCadastro=service.hoje_iso(),
            status="Ativo",
        ), 201
    except ValueError as error:
        return jsonify(error=str(error)), 400


@app.post("/api/visitas")
@authenticated
def create_visit():
    payload, error = payload_or_error()
    if error:
        return error

    try:
        cliente = required_text(payload, "cliente")
        data_agendada = required_text(payload, "dataAgendada")
        local = optional_text(payload, "local")
        motivo = optional_text(payload, "motivo")

        service = get_service()
        visit_id = service.agendar_visita(cliente, data_agendada, local, motivo)
        return jsonify(
            id=visit_id,
            cliente=cliente,
            dataAgendada=data_agendada,
            local=local,
            motivo=motivo,
            concluida=False,
        ), 201
    except ValueError as error:
        return jsonify(error=str(error)), 400


@app.patch("/api/visitas/<visit_id>/concluir")
@authenticated
def complete_visit(visit_id: str):
    try:
        get_service().concluir_visita(visit_id)
        return jsonify(id=visit_id, concluida=True)
    except ValueError as error:
        return jsonify(error=str(error)), 404


@app.delete("/api/visitas/<visit_id>")
@authenticated
def delete_visit(visit_id: str):
    try:
        get_service().excluir_visita(visit_id)
        return jsonify(id=visit_id, excluida=True)
    except ValueError as error:
        return jsonify(error=str(error)), 404
