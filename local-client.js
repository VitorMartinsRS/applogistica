(() => {
    const STORAGE_KEY = "repvendasapp.demo.v1";
    const validCompanies = ["Arla Eco 32", "Bardahl", "Triplo X"];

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

    function saveState(state) {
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
            saveState(state);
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
            saveState(state);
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
            saveState(state);
            return visit;
        }

        const completeMatch = /^\/visitas\/([^/]+)\/concluir$/.exec(path);
        if (method === "PATCH" && completeMatch) {
            const visit = state.visits.find(item => item.id === decodeURIComponent(completeMatch[1]));
            if (!visit) throw new Error("Visita não encontrada.");
            visit.concluida = true;
            state.lastVisits[visit.cliente] = today();
            state.clients.filter(client => normalizeName(client.nome) === normalizeName(visit.cliente)).forEach(client => { client.status = "Ativo"; });
            saveState(state);
            return { id: visit.id, concluida: true };
        }

        const deleteVisitMatch = /^\/visitas\/([^/]+)$/.exec(path);
        if (method === "DELETE" && deleteVisitMatch) {
            const id = decodeURIComponent(deleteVisitMatch[1]);
            const exists = state.visits.some(item => item.id === id);
            if (!exists) throw new Error("Visita não encontrada.");
            state.visits = state.visits.filter(item => item.id !== id);
            saveState(state);
            return { id, excluida: true };
        }

        throw new Error(`Operação não suportada: ${method} ${path}`);
    };

    window.addEventListener("load", () => {
        window.dispatchEvent(new Event("repvendas:authenticated"));
    });

    const state = loadState();

    function seedDemoData() {
        if (localStorage.getItem(`${STORAGE_KEY}.seeded.v3`)) return;

        const empresas = ["Arla Eco 32", "Bardahl", "Triplo X"];
        const produtos = [
            ["Arla 20L", "1.480,00", "30 dias"],
            ["Lubrificante premium", "890,00", "21 dias"],
            ["Aditivo para motor", "1.240,00", "30 dias"],
            ["Linha completa", "2.150,00", "45 dias"],
            ["Lubrificante industrial", "1.680,00", "30 dias"]
        ];
        const prefixos = ["Comercial", "Distribuidora", "Auto Peças", "Transportadora", "Posto", "Frota", "Mecânica", "Oficina", "Atacadista", "Centro Automotivo", "Logística", "Serviços"];

        const grupos = [
            ["São Francisco", ["Petrolina", "Santa Maria da Boa Vista", "Lagoa Grande", "Cabrobó", "Orocó", "Afrânio", "Floresta", "Itacuruba", "Carnaubeira da Penha", "Belém do São Francisco"]],
            ["Sertão", ["Salgueiro", "Serra Talhada", "Araripina", "Ouricuri", "Arcoverde", "Sertânia", "Buíque", "Santa Cruz", "Afogados da Ingazeira", "Flores"]],
            ["Agreste", ["Garanhuns", "Caruaru", "Bezerros", "Gravatá", "Brejo da Madre de Deus", "Santa Cruz do Capibaribe", "Surubim", "Pesqueira", "Lajedo", "Arcoverde"]],
            ["Mata", ["Vitória de Santo Antão", "Palmares", "Escada", "Barreiros", "Nazaré da Mata", "Timbaúba", "Goiana", "Limoeiro", "Ribeirão", "Carpina"]],
            ["RMR", ["Recife", "Olinda", "Jaboatão dos Guararapes", "Paulista", "Cabo de Santo Agostinho", "Igarassu", "Abreu e Lima", "São Lourenço da Mata", "Moreno", "Camaragibe"]]
        ];

        state.clients = [];
        state.visits = [];
        state.lastVisits = {};

        let sequence = 1;
        grupos.forEach(([mesorregiao, cidades]) => {
            cidades.forEach((cidade, cityIndex) => {
                const quantidade = cidade === "Garanhuns" ? 18 : 10;
                for (let i = 1; i <= quantidade; i++) {
                    const empresa = empresas[(sequence - 1) % empresas.length];
                    const produto = produtos[(sequence + i) % produtos.length];
                    const nome = `${prefixos[(sequence + i) % prefixos.length]} ${cidade} ${String(i).padStart(2, "0")}`;
                    const telefone = `(81) 9${String(1000 + sequence * 37).slice(-4)}-${String(1000 + i * 101).slice(-4)}`;

                    state.clients.push({
                        id: `cliente-${mesorregiao}-${sequence}`,
                        nome,
                        cidade,
                        empresa,
                        documento: `${String(10 + (sequence % 89)).padStart(2, "0")}.${String(100 + (sequence % 800)).padStart(3, "0")}.${String(100 + (sequence % 800)).padStart(3, "0")}/0001-${String(sequence % 100).padStart(2, "0")}`,
                        contato: ["Ana Souza", "Carlos Lima", "Marina Alves", "Ricardo Moura"][sequence % 4],
                        telefones: [telefone],
                        telefone,
                        produto: produto[0],
                        preco: produto[1],
                        prazo: produto[2],
                        dataCadastro: `2026-${String((sequence % 9) + 2).padStart(2, "0")}-${String((sequence % 25) + 1).padStart(2, "0")}`,
                        status: sequence % 7 === 0 ? "Inativo" : "Ativo"
                    });

                    if (sequence % 4 === 0) {
                        state.lastVisits[nome] = `2026-${String((sequence % 3) + 9).padStart(2, "0")}-${String((sequence % 27) + 1).padStart(2, "0")}`;
                    }
                    sequence++;
                }
            });
        });

        // Garanhuns recebe 18 clientes diretamente; Iati recebe uma concentração de 12 clientes.
        for (let i = 1; i <= 12; i++) {
            const empresa = empresas[(i - 1) % empresas.length];
            const produto = produtos[(i + 1) % produtos.length];
            const nome = `Cliente Iati ${String(i).padStart(2, "0")}`;
            const telefone = `(87) 9${String(2100 + i * 23).slice(-4)}-${String(3000 + i * 37).slice(-4)}`;
            state.clients.push({
                id: `cliente-iati-${i}`,
                nome,
                cidade: "Iati",
                empresa,
                documento: `13.456.789/000${String(i).padStart(2, "0")}-00`,
                contato: ["Paulo Nunes", "Luiza Costa", "João Pedro", "Fernanda Rocha"][i % 4],
                telefones: [telefone],
                telefone,
                produto: produto[0],
                preco: produto[1],
                prazo: produto[2],
                dataCadastro: `2026-10-${String(i).padStart(2, "0")}`,
                status: i % 5 === 0 ? "Inativo" : "Ativo"
            });
            if (i % 3 === 0) state.lastVisits[nome] = `2026-11-${String(i).padStart(2, "0")}`;
        }

        const clientesParaVisitas = state.clients.filter((_, index) => index % 9 === 0).slice(0, 24);
        state.visits = clientesParaVisitas.map((cliente, index) => ({
            id: `visita-demo-${index + 1}`,
            cliente: cliente.nome,
            dataAgendada: `2026-12-${String((index % 25) + 3).padStart(2, "0")}`,
            local: cliente.cidade,
            motivo: index % 3 === 0 ? "Apresentação de linha" : index % 3 === 1 ? "Reposição comercial" : "Visita de acompanhamento",
            concluida: index % 6 === 0
        }));

        saveState(state);
        localStorage.setItem(`${STORAGE_KEY}.seeded.v3`, "true");
    }

    seedDemoData();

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
            saveState(state);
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
            saveState(state);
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
            saveState(state);
            return visit;
        }

        const completeMatch = /^\/visitas\/([^/]+)\/concluir$/.exec(path);
        if (method === "PATCH" && completeMatch) {
            const visit = state.visits.find(item => item.id === decodeURIComponent(completeMatch[1]));
            if (!visit) throw new Error("Visita não encontrada.");
            visit.concluida = true;
            state.lastVisits[visit.cliente] = today();
            state.clients.filter(client => normalizeName(client.nome) === normalizeName(visit.cliente)).forEach(client => { client.status = "Ativo"; });
            saveState(state);
            return { id: visit.id, concluida: true };
        }

        const deleteVisitMatch = /^\/visitas\/([^/]+)$/.exec(path);
        if (method === "DELETE" && deleteVisitMatch) {
            const id = decodeURIComponent(deleteVisitMatch[1]);
            const exists = state.visits.some(item => item.id === id);
            if (!exists) throw new Error("Visita não encontrada.");
            state.visits = state.visits.filter(item => item.id !== id);
            saveState(state);
            return { id, excluida: true };
        }

        throw new Error(`Operação não suportada: ${method} ${path}`);
    };

    window.addEventListener("load", () => {
        window.dispatchEvent(new Event("repvendas:authenticated"));
    });
})();
