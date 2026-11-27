"""
RepVendasApp - Módulo Python de Integração com Firebase Firestore
Representação Renato Silva (Pernambuco - 184 Municípios)

Este script conecta-se diretamente às mesmas coleções utilizadas pelo mapa web:
  - artifacts/{app_id}/public/data/RepVendasApp_clientes
  - artifacts/{app_id}/public/data/RepVendasApp_visitas
  - artifacts/{app_id}/public/data/RepVendasApp_ultimas_visitas

Requisitos:
  pip install firebase-admin
"""

from datetime import date, datetime
from urllib.parse import quote
from zoneinfo import ZoneInfo
import os
import sys

try:
    import firebase_admin
    from firebase_admin import credentials, firestore
except ImportError:
    print("Biblioteca 'firebase-admin' não encontrada.")
    print("Instale executando: pip install firebase-admin")
    sys.exit(1)


DB_NAMESPACE = "RepVendasApp"
EMPRESAS_VALIDAS = ("Arla Eco 32", "Bardahl", "Triplo X")


class RepVendasFirestoreService:
    """Serviço de acesso e regras de negócio do banco RepVendasApp no Firestore."""

    def __init__(self, service_account_path: str = "serviceAccountKey.json", app_id: str = DB_NAMESPACE):
        self.app_id = app_id
        self.db = self._conectar_firebase(service_account_path)

    def _conectar_firebase(self, service_account_path: str):
        """Inicializa a conexão com o Firebase Admin SDK usando a chave de serviço JSON."""
        if not firebase_admin._apps:
            if os.path.exists(service_account_path):
                cred = credentials.Certificate(service_account_path)
                firebase_admin.initialize_app(cred)
            else:
                # Tenta credenciais padrão do ambiente (GOOGLE_APPLICATION_CREDENTIALS)
                firebase_admin.initialize_app()
        return firestore.client()

    # -------------------------------------------------------------------------
    # Referências das Coleções (Espelhando a estrutura do Mapa Web)
    # -------------------------------------------------------------------------
    def _clientes_ref(self):
        return (
            self.db.collection("artifacts")
            .document(self.app_id)
            .collection("public")
            .document("data")
            .collection(f"{DB_NAMESPACE}_clientes")
        )

    def _visitas_ref(self):
        return (
            self.db.collection("artifacts")
            .document(self.app_id)
            .collection("public")
            .document("data")
            .collection(f"{DB_NAMESPACE}_visitas")
        )

    def _ultimas_visitas_ref(self):
        return (
            self.db.collection("artifacts")
            .document(self.app_id)
            .collection("public")
            .document("data")
            .collection(f"{DB_NAMESPACE}_ultimas_visitas")
        )

    # -------------------------------------------------------------------------
    # Utilitários de Data e Regras de Negócio (30 dias / 90 dias)
    # -------------------------------------------------------------------------
    @staticmethod
    def hoje_iso() -> str:
        return datetime.now(ZoneInfo("America/Recife")).date().isoformat()

    @staticmethod
    def calcular_dias_desde(iso_date: str) -> int:
        if not iso_date:
            return 0
        try:
            data_ref = datetime.strptime(iso_date, "%Y-%m-%d").date()
            hoje = datetime.now(ZoneInfo("America/Recife")).date()
            return max(0, (hoje - data_ref).days)
        except ValueError:
            return 0

    def obter_mapa_ultimas_visitas(self) -> dict[str, str]:
        """Retorna um dicionário {nome_cliente: data_ultima_visita_iso}."""
        mapa = {}
        for doc_snap in self._ultimas_visitas_ref().stream():
            dados = doc_snap.to_dict() or {}
            cliente = dados.get("cliente")
            data_ultima = dados.get("dataUltima")
            if cliente and data_ultima:
                mapa[cliente] = data_ultima
        return mapa

    # -------------------------------------------------------------------------
    # Operações de Clientes
    # -------------------------------------------------------------------------
    def cadastrar_cliente(
        self,
        nome: str,
        cidade: str,
        empresa: str,
        documento: str = "",
        contato: str = "",
        telefones: list[str] | None = None,
        produto: str = "",
        preco: str = "",
        prazo: str = "",
    ) -> str:
        """Cadastra um novo cliente na coleção RepVendasApp_clientes."""
        if empresa not in EMPRESAS_VALIDAS:
            raise ValueError(f"Empresa inválida '{empresa}'. Escolha entre: {', '.join(EMPRESAS_VALIDAS)}")

        lista_fones = [t.strip() for t in (telefones or []) if t and t.strip()]
        payload = {
            "nome": nome.strip(),
            "documento": documento.strip(),
            "contato": contato.strip(),
            "telefone": lista_fones[0] if lista_fones else "",
            "telefones": lista_fones,
            "cidade": cidade.strip(),
            "produto": produto.strip(),
            "preco": preco.strip(),
            "prazo": prazo.strip(),
            "empresa": empresa,
            "dataCadastro": self.hoje_iso(),
            "status": "Ativo",
        }
        _, doc_ref = self._clientes_ref().add(payload)
        return doc_ref.id

    def listar_clientes(self, empresa: str | None = None, cidade: str | None = None) -> list[dict]:
        """Lista clientes aplicando a regra automática de inatividade (> 90 dias sem visita)."""
        ultimas_visitas = self.obter_mapa_ultimas_visitas()
        resultado = []

        for doc_snap in self._clientes_ref().stream():
            cli = doc_snap.to_dict() or {}
            cli["id"] = doc_snap.id

            if empresa and cli.get("empresa") != empresa:
                continue
            if cidade and cli.get("cidade", "").lower() != cidade.strip().lower():
                continue

            data_ref = ultimas_visitas.get(cli.get("nome", "")) or cli.get("dataCadastro") or self.hoje_iso()
            dias_sem_visita = self.calcular_dias_desde(data_ref)
            cli["diasSemVisita"] = dias_sem_visita
            cli["status"] = "Inativo" if dias_sem_visita > 90 else cli.get("status", "Ativo")
            resultado.append(cli)

        return sorted(resultado, key=lambda c: c.get("nome", "").lower())

    def sincronizar_status_inativos_90_dias(self) -> int:
        """Atualiza no Firestore para 'Inativo' todos os clientes com mais de 90 dias sem visita."""
        ultimas_visitas = self.obter_mapa_ultimas_visitas()
        atualizados = 0

        for doc_snap in self._clientes_ref().stream():
            cli = doc_snap.to_dict() or {}
            data_ref = ultimas_visitas.get(cli.get("nome", "")) or cli.get("dataCadastro") or self.hoje_iso()
            dias = self.calcular_dias_desde(data_ref)
            if dias > 90 and cli.get("status") != "Inativo":
                doc_snap.reference.update({"status": "Inativo"})
                atualizados += 1

        return atualizados

    # -------------------------------------------------------------------------
    # Operações da Agenda Comercial (Agendar Visitas & Pendências)
    # -------------------------------------------------------------------------
    def agendar_visita(
        self,
        cliente: str,
        data_agendada: str,
        local: str = "",
        motivo: str = "",
    ) -> str:
        """Agenda uma visita comercial na coleção RepVendasApp_visitas."""
        datetime.strptime(data_agendada, "%Y-%m-%d")  # Valida formato YYYY-MM-DD
        payload = {
            "cliente": cliente.strip(),
            "motivo": motivo.strip(),
            "local": local.strip(),
            "dataAgendada": data_agendada,
            "concluida": False,
        }
        _, doc_ref = self._visitas_ref().add(payload)
        return doc_ref.id

    def listar_visitas(self) -> list[dict]:
        """Lista visitas agendadas e concluídas para a interface web."""
        resultado = []
        for doc_snap in self._visitas_ref().stream():
            visita = doc_snap.to_dict() or {}
            visita["id"] = doc_snap.id
            resultado.append(visita)
        return sorted(resultado, key=lambda v: v.get("dataAgendada", ""))

    def excluir_visita(self, visita_id: str) -> None:
        """Remove uma visita pelo identificador."""
        visita_ref = self._visitas_ref().document(visita_id)
        if not visita_ref.get().exists:
            raise ValueError(f"Visita '{visita_id}' não encontrada.")
        visita_ref.delete()

    def concluir_visita(self, visita_id: str) -> None:
        """Marca visita como concluída, registra a data de hoje como última visita e reativa o cliente."""
        visita_ref = self._visitas_ref().document(visita_id)
        snap = visita_ref.get()
        if not snap.exists:
            raise ValueError(f"Visita '{visita_id}' não encontrada.")

        dados = snap.to_dict() or {}
        nome_cliente = dados.get("cliente", "").strip()
        hoje = self.hoje_iso()

        visita_ref.update({"concluida": True})

        if nome_cliente:
            doc_key = quote(nome_cliente.lower(), safe="")
            self._ultimas_visitas_ref().document(doc_key).set({
                "cliente": nome_cliente,
                "dataUltima": hoje,
            })

            # Reativa registros do cliente caso estivesse inativo
            for cli_snap in self._clientes_ref().stream():
                cli = cli_snap.to_dict() or {}
                if cli.get("nome", "").strip().lower() == nome_cliente.lower():
                    cli_snap.reference.update({"status": "Ativo"})

    def obter_pendencias_e_alertas(self) -> dict:
        """
        Retorna as pendências da Agenda:
          - alertas_29_dias: clientes onde falta 1 dia para completar 30 dias desde a última visita
          - visitas_agendadas: visitas futuras ainda não concluídas
          - historico_visitas: contagem de dias desde a última visita de cada cliente
        """
        ultimas_visitas = self.obter_mapa_ultimas_visitas()
        alertas_29 = []
        historico = []

        for cliente, data_ultima in ultimas_visitas.items():
            dias = self.calcular_dias_desde(data_ultima)
            registro = {
                "cliente": cliente,
                "dataUltima": data_ultima,
                "diasDesdeUltimaVisita": dias,
                "falta1DiaPara30": dias == 29,
                "inativoMais90Dias": dias > 90,
            }
            historico.append(registro)
            if dias == 29:
                alertas_29.append(registro)

        visitas_agendadas = []
        for doc_snap in self._visitas_ref().stream():
            v = doc_snap.to_dict() or {}
            if not v.get("concluida", False):
                v["id"] = doc_snap.id
                visitas_agendadas.append(v)

        visitas_agendadas.sort(key=lambda x: x.get("dataAgendada", ""))
        historico.sort(key=lambda x: x["diasDesdeUltimaVisita"], reverse=True)

        return {
            "alertas_29_dias": alertas_29,
            "visitas_agendadas": visitas_agendadas,
            "historico_visitas": historico,
        }


def menu_interativo():
    """Interface de linha de comando para gerenciar o banco RepVendasApp."""
    print("============================================================")
    print("  RepVendasApp - Gestão Comercial (Representação Renato Silva)")
    print("============================================================")
    caminho_chave = input("Caminho da chave Firebase JSON [serviceAccountKey.json]: ").strip() or "serviceAccountKey.json"

    try:
        service = RepVendasFirestoreService(service_account_path=caminho_chave)
        print("Conectado com sucesso ao banco RepVendasApp!\n")
    except Exception as exc:
        print(f"Erro ao conectar no Firebase: {exc}")
        return

    while True:
        print("\n--- MENU PRINCIPAL (RepVendasApp) ---")
        print("1. Listar clientes (por empresa ou geral)")
        print("2. Cadastrar novo cliente")
        print("3. Agendar visita")
        print("4. Concluir visita agendada")
        print("5. Ver pendências e alertas (29/30 dias e histórico)")
        print("6. Atualizar status de inativos (> 90 dias sem visita)")
        print("0. Sair")

        opcao = input("Escolha uma opção: ").strip()

        if opcao == "1":
            emp = input("Filtrar por empresa (Arla Eco 32 / Bardahl / Triplo X ou Enter para todas): ").strip() or None
            clientes = service.listar_clientes(empresa=emp)
            print(f"\nTotal encontrado: {len(clientes)} cliente(s)")
            for c in clientes:
                print(
                    f" - {c.get('nome')} | {c.get('cidade')} | {c.get('empresa')} | "
                    f"Status: {c.get('status')} ({c.get('diasSemVisita')} dias)"
                )

        elif opcao == "2":
            nome = input("Nome do Cliente *: ").strip()
            cidade = input("Cidade (PE) *: ").strip()
            empresa = input("Empresa (Arla Eco 32 / Bardahl / Triplo X) *: ").strip()
            documento = input("CNPJ/CPF: ").strip()
            contato = input("Contato: ").strip()
            fones_raw = input("Telefones (separe por vírgula se houver mais de um): ").strip()
            telefones = [f.strip() for f in fones_raw.split(",") if f.strip()]
            produto = input("Produto: ").strip()
            preco = input("Preço (R$): ").strip()
            prazo = input("Prazo: ").strip()

            try:
                novo_id = service.cadastrar_cliente(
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
                print(f"Cliente '{nome}' salvo com sucesso! ID: {novo_id}")
            except Exception as exc:
                print(f"Erro ao cadastrar cliente: {exc}")

        elif opcao == "3":
            cliente = input("Nome do Cliente *: ").strip()
            local = input("Local / Cidade (opcional): ").strip()
            motivo = input("Motivo da Visita (opcional): ").strip()
            data_agendada = input("Data Agendada (AAAA-MM-DD) *: ").strip()
            try:
                visita_id = service.agendar_visita(
                    cliente=cliente,
                    data_agendada=data_agendada,
                    local=local,
                    motivo=motivo,
                )
                print(f"Visita agendada com sucesso! ID: {visita_id}")
            except Exception as exc:
                print(f"Erro ao agendar visita: {exc}")

        elif opcao == "4":
            pend = service.obter_pendencias_e_alertas()
            agendadas = pend["visitas_agendadas"]
            if not agendadas:
                print("Nenhuma visita pendente para concluir.")
                continue
            for idx, v in enumerate(agendadas, start=1):
                print(f"{idx}. [{v['id']}] {v['cliente']} - Data: {v.get('dataAgendada')} - Local: {v.get('local', '-')}")
            escolha = input("Digite o número da visita concluída: ").strip()
            if escolha.isdigit() and 1 <= int(escolha) <= len(agendadas):
                visita_sel = agendadas[int(escolha) - 1]
                service.concluir_visita(visita_sel["id"])
                print(f"Visita de '{visita_sel['cliente']}' concluída e data atualizada!")

        elif opcao == "5":
            pend = service.obter_pendencias_e_alertas()
            print("\n[ALERTA 30 DIAS - Falta 1 dia para completar 30 dias]")
            if not pend["alertas_29_dias"]:
                print(" - Nenhum alerta no momento.")
            for a in pend["alertas_29_dias"]:
                print(f" * {a['cliente']} | Última visita: {a['dataUltima']} ({a['diasDesdeUltimaVisita']} dias)")

            print("\n[CLIENTES AGENDADOS]")
            if not pend["visitas_agendadas"]:
                print(" - Nenhuma visita agendada.")
            for v in pend["visitas_agendadas"]:
                print(f" * {v['cliente']} | Data: {v.get('dataAgendada')} | Local: {v.get('local', '-')} | Motivo: {v.get('motivo', '-')}")

            print("\n[HISTÓRICO - DESDE A ÚLTIMA VISITA]")
            for h in pend["historico_visitas"]:
                tag = " [INATIVO +90 DIAS]" if h["inativoMais90Dias"] else ""
                print(f" * {h['cliente']} | Última: {h['dataUltima']} | {h['diasDesdeUltimaVisita']} dia(s){tag}")

        elif opcao == "6":
            qtd = service.sincronizar_status_inativos_90_dias()
            print(f"Sincronização concluída: {qtd} cliente(s) marcados como Inativo (> 90 dias sem visita).")

        elif opcao == "0":
            print("Encerrando RepVendasApp...")
            break
        else:
            print("Opção inválida.")


if __name__ == "__main__":
    menu_interativo()