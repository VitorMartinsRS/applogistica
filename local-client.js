(() => {
    const STORAGE_KEY = "repvendasapp.demo.v1";
    const validCompanies = ["Arla Eco 32", "Bardahl", "Triplo X"];

    const state = loadState();

    function loadState() {
        try {
            const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
            if (saved && typeof saved === "object") {
                return {
                    clients: Array.isArray(saved.clients) ? saved.clients : [],
                    visits: Array.isArray(saved.visits) ? saved.visits : [],
                    lastVisits: saved.lastVisits && typeof saved.lastVisits === "object" ? saved.lastVisits : {}
                };
            }
        } catch (_) {}
        return { clients: [], visits: [], lastVisits: {} };
    }

    function saveState() {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }

    function today() {
        return new Intl.DateTimeFormat("en-CA", {
            timeZone: "America/Recife",
            year: "numeric",
            month: "2-digit",
            day: "2-digit"
        }).format(new Date());
    }

    function requiredText(payload, key) {
        const value = payload[key];
        if (typeof value !== "string" || !value.trim()) throw new Error(`O campo '${key}' é obrigatório.`);
        return value.trim();
    }

    function optionalText(payload, key) {
        const value = payload[key] ?? "";
        if (typeof value !== "string") throw new Error(`O campo '${key}' deve ser um texto.`);
        return value.trim();
    }

    function normalizeName(value) {
        return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim().toLowerCase();
    }

    function createId(prefix) {
        return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    }

    window.repVendasRequest = async (path, options = {}) => {
        const method = (options.method || "GET").toUpperCase();
        const payload = typeof options.body === "string" ? JSON.parse(options.body) : options.body || {};

        if (method === "GET" && path === "/state") {
            const currentDay = today();
            const clients = state.clients.map(client => {
                const reference = state.lastVisits[client.nome] || client.dataCadastro || currentDay;
                const [y, m, d] = reference.split("-").map(Number);
                const days = Math.max(0, Math.floor((Date.UTC(...[Number(currentDay.slice(0, 4)), Number(currentDay.slice(5, 7)) - 1, Number(currentDay.slice(8, 10))]) - Date.UTC(y, m - 1, d)) / 86400000));
                return { ...client, diasSemVisita: days, status: days > 90 ? "Inativo" : client.status || "Ativo" };
            });
            return { clients, visits: state.visits, lastVisits: state.lastVisits };
        }

        if (method === "POST" && path === "/clientes") {
            const nome = requiredText(payload, "nome");
            const cidade = requiredText(payload, "cidade");
            const empresa = requiredText(payload, "empresa");
            if (!validCompanies.includes(empresa)) throw new Error("Empresa inválida.");
            const telefones = payload.telefones ?? [];
            if (!Array.isArray(telefones) || !telefones.every(phone => typeof phone === "string")) throw new Error("A lista de telefones é inválida.");

            const duplicateDocument = optionalText(payload, "documento");
            const duplicate = state.clients.find(client =>
                (duplicateDocument && normalizeName(client.documento) === normalizeName(duplicateDocument)) ||
                (!duplicateDocument && !client.documento && normalizeName(client.nome) === normalizeName(nome) && normalizeName(client.cidade) === normalizeName(cidade) && client.empresa === empresa)
            );
            if (duplicate) throw new Error(duplicateDocument ? "Já existe um cliente cadastrado com este CPF/CNPJ." : "Já existe um cliente com o mesmo nome, cidade e empresa.");

            const client = {
                id: createId("cliente"), nome, cidade, empresa,
                documento: duplicateDocument,
                contato: optionalText(payload, "contato"),
                telefones: telefones.map(phone => phone.trim()).filter(Boolean),
                produto: optionalText(payload, "produto"),
                preco: optionalText(payload, "preco"),
                prazo: optionalText(payload, "prazo"),
                dataCadastro: today(), status: "Ativo"
            };
            client.telefone = client.telefones[0] || "";
            state.clients.push(client);
            saveState();
            return client;
        }

        const deleteClientMatch = /^\/clientes\/([^/]+)$/.exec(path);
        if (method === "DELETE" && deleteClientMatch) {
            const id = decodeURIComponent(deleteClientMatch[1]);
            const client = state.clients.find(item => item.id === id);
            if (!client) throw new Error("Cliente não encontrado.");
            const others = state.clients.filter(item => item.id !== id && normalizeName(item.nome) === normalizeName(client.nome));
            state.clients = state.clients.filter(item => item.id !== id);
            if (others.length === 0) {
                state.visits = state.visits.filter(item => normalizeName(item.cliente) !== normalizeName(client.nome));
                delete state.lastVisits[client.nome];
            }
            saveState();
            return { id, excluida: true, historicoPreservado: others.length > 0 };
        }

        if (method === "POST" && path === "/visitas") {
            const visit = {
                id: createId("visita"),
                cliente: requiredText(payload, "cliente"),
                dataAgendada: requiredText(payload, "dataAgendada"),
                local: optionalText(payload, "local"),
                motivo: optionalText(payload, "motivo"),
                concluida: false
            };
            state.visits.push(visit);
            saveState();
            return visit;
        }

        const completeMatch = /^\/visitas\/([^/]+)\/concluir$/.exec(path);
        if (method === "PATCH" && completeMatch) {
            const visit = state.visits.find(item => item.id === decodeURIComponent(completeMatch[1]));
            if (!visit) throw new Error("Visita não encontrada.");
            visit.concluida = true;
            state.lastVisits[visit.cliente] = today();
            state.clients.filter(client => normalizeName(client.nome) === normalizeName(visit.cliente)).forEach(client => { client.status = "Ativo"; });
            saveState();
            return { id: visit.id, concluida: true };
        }

        const deleteVisitMatch = /^\/visitas\/([^/]+)$/.exec(path);
        if (method === "DELETE" && deleteVisitMatch) {
            const id = decodeURIComponent(deleteVisitMatch[1]);
            const exists = state.visits.some(item => item.id === id);
            if (!exists) throw new Error("Visita não encontrada.");
            state.visits = state.visits.filter(item => item.id !== id);
            saveState();
            return { id, excluida: true };
        }

        throw new Error(`Operação não suportada: ${method} ${path}`);
    };

    window.addEventListener("load", () => {
        window.dispatchEvent(new Event("repvendas:authenticated"));
    });
})();
