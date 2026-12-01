const firebaseConfig = {
    apiKey: "AIzaSyBjgitjlDUcqyqDZb_p5J8YiPDbNGWYqhI",
    authDomain: "repvendasapp.firebaseapp.com",
    projectId: "repvendasapp",
    storageBucket: "repvendasapp.firebasestorage.app",
    messagingSenderId: "793964871784",
    appId: "1:793964871784:web:e214f4bb7f7eba981ebbdd"
};

firebase.initializeApp(firebaseConfig);

const auth = firebase.auth();
const firestore = firebase.firestore();
const authGate = document.getElementById("authGate");
const authStatus = document.getElementById("authStatus");
const googleSignInBtn = document.getElementById("googleSignInBtn");
const retryConnectionBtn = document.getElementById("retryConnectionBtn");
const authSignOutBtn = document.getElementById("authSignOutBtn");
const signOutBtn = document.getElementById("signOutBtn");
const signedInUser = document.getElementById("signedInUser");
const signedInEmail = document.getElementById("signedInEmail");
const authorizedEmail = "rep.renatosilva.vendas@gmail.com";
const dataRef = firestore.collection("artifacts")
    .doc("RepVendasApp")
    .collection("public")
    .doc("data");
const clientsRef = dataRef.collection("RepVendasApp_clientes");
const visitsRef = dataRef.collection("RepVendasApp_visitas");
const lastVisitsRef = dataRef.collection("RepVendasApp_ultimas_visitas");
const validCompanies = ["Arla Eco 32", "Bardahl", "Triplo X"];
const { findDuplicateClient, normalizeClientName, shouldDeleteClientHistory } = window.repVendasClientValidation;
let notifiedUserId = null;
let signInPending = false;

function getTodayRecife() {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Recife",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
}

function calculateDaysSince(isoDate, today) {
    const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate || "");
    if (!dateMatch) return 0;

    const reference = Date.UTC(Number(dateMatch[1]), Number(dateMatch[2]) - 1, Number(dateMatch[3]));
    const [year, month, day] = today.split("-").map(Number);
    const current = Date.UTC(year, month - 1, day);
    return Math.max(0, Math.floor((current - reference) / 86400000));
}

function requiredText(payload, key) {
    const value = payload[key];
    if (typeof value !== "string" || !value.trim()) {
        throw new Error(`O campo '${key}' é obrigatório.`);
    }
    return value.trim();
}

function optionalText(payload, key) {
    const value = payload[key] ?? "";
    if (typeof value !== "string") {
        throw new Error(`O campo '${key}' deve ser um texto.`);
    }
    return value.trim();
}

function lastVisitDocumentId(clientName) {
    return encodeURIComponent(clientName.toLowerCase()).replace(/[!'()*]/g, character =>
        `%${character.charCodeAt(0).toString(16).toUpperCase()}`
    );
}

async function loadState() {
    const [clientsSnapshot, visitsSnapshot, lastVisitsSnapshot] = await Promise.all([
        clientsRef.get(),
        visitsRef.get(),
        lastVisitsRef.get()
    ]);
    const lastVisits = {};
    lastVisitsSnapshot.forEach(document => {
        const data = document.data() || {};
        if (data.cliente && data.dataUltima) {
            lastVisits[data.cliente] = data.dataUltima;
        }
    });

    const today = getTodayRecife();
    const clients = clientsSnapshot.docs.map(document => {
        const client = document.data() || {};
        const dateReference = lastVisits[client.nome] || client.dataCadastro || today;
        const daysWithoutVisit = calculateDaysSince(dateReference, today);
        return {
            ...client,
            id: document.id,
            diasSemVisita: daysWithoutVisit,
            status: daysWithoutVisit > 90 ? "Inativo" : client.status || "Ativo"
        };
    }).sort((left, right) => (left.nome || "").localeCompare(right.nome || "", "pt-BR"));

    const visits = visitsSnapshot.docs.map(document => ({
        ...(document.data() || {}),
        id: document.id
    })).sort((left, right) => (left.dataAgendada || "").localeCompare(right.dataAgendada || ""));

    return { clients, visits, lastVisits };
}

async function createClient(payload) {
    const nome = requiredText(payload, "nome");
    const cidade = requiredText(payload, "cidade");
    const empresa = requiredText(payload, "empresa");
    if (!validCompanies.includes(empresa)) {
        throw new Error("Empresa inválida.");
    }

    const phones = payload.telefones ?? [];
    if (!Array.isArray(phones) || !phones.every(phone => typeof phone === "string")) {
        throw new Error("A lista de telefones é inválida.");
    }
    const client = {
        nome,
        cidade,
        empresa,
        documento: optionalText(payload, "documento"),
        contato: optionalText(payload, "contato"),
        telefones: phones.map(phone => phone.trim()).filter(Boolean),
        produto: optionalText(payload, "produto"),
        preco: optionalText(payload, "preco"),
        prazo: optionalText(payload, "prazo"),
        dataCadastro: getTodayRecife(),
        status: "Ativo"
    };
    client.telefone = client.telefones[0] || "";
    const existingClients = await clientsRef.get();
    const duplicate = findDuplicateClient(
        existingClients.docs.map(document => document.data() || {}),
        client
    );
    if (duplicate?.type === "documento") {
        throw new Error("Já existe um cliente cadastrado com este CPF/CNPJ.");
    }
    if (duplicate) {
        throw new Error("Já existe um cliente com o mesmo nome, cidade e empresa.");
    }

    const document = await clientsRef.add(client);
    return { ...client, id: document.id };
}

async function deleteClient(clientId) {
    if (!clientId) {
        throw new Error("O cliente selecionado é inválido.");
    }

    const clientsSnapshot = await clientsRef.get();
    const clientDocument = clientsSnapshot.docs.find(document => document.id === clientId);
    if (!clientDocument) {
        throw new Error("Cliente não encontrado.");
    }

    const client = clientDocument.data() || {};
    const clientName = (client.nome || "").trim();
    const normalizedName = normalizeClientName(clientName);
    if (!normalizedName) {
        throw new Error("Não é possível excluir: o cliente está sem um nome válido.");
    }

    const otherClients = clientsSnapshot.docs.map(document => ({
        ...(document.data() || {}),
        id: document.id
    }));
    if (!shouldDeleteClientHistory(otherClients, clientId, clientName)) {
        await clientDocument.ref.delete();
        return { id: clientId, excluida: true, visitasExcluidas: 0, historicoPreservado: true };
    }

    const visitsSnapshot = await visitsRef.get();
    const relatedVisits = visitsSnapshot.docs.filter(document =>
        normalizeClientName((document.data() || {}).cliente) === normalizedName
    );
    const writesCount = relatedVisits.length + 2;
    if (writesCount > 500) {
        throw new Error("Este cliente tem muitos registros relacionados para excluir em uma única operação.");
    }

    const batch = firestore.batch();
    batch.delete(clientDocument.ref);
    relatedVisits.forEach(document => batch.delete(document.ref));
    batch.delete(lastVisitsRef.doc(lastVisitDocumentId(clientName)));
    await batch.commit();

    return { id: clientId, excluida: true, visitasExcluidas: relatedVisits.length };
}

function validateDate(dateValue) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateValue);
    if (!match) throw new Error("Data agendada inválida.");
    const parsedDate = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    if (parsedDate.toISOString().slice(0, 10) !== dateValue) {
        throw new Error("Data agendada inválida.");
    }
}

async function signInWithGoogle() {
    if (signInPending) return;
    signInPending = true;
    authStatus.textContent = "Abrindo o login do Google...";
    googleSignInBtn.disabled = true;
    try {
        const provider = new firebase.auth.GoogleAuthProvider();
        await auth.signInWithPopup(provider);
    } catch (error) {
        signInPending = false;
        authStatus.textContent = `Não foi possível entrar: ${error.message}`;
        googleSignInBtn.disabled = false;
    }
}

googleSignInBtn.addEventListener("click", signInWithGoogle);
googleSignInBtn.disabled = false;

retryConnectionBtn.addEventListener("click", async () => {
    if (auth.currentUser) {
        notifyAuthenticated(auth.currentUser);
    } else {
        await signInWithGoogle();
    }
});

async function signOut() {
    try {
        await auth.signOut();
    } catch (error) {
        authGate.hidden = false;
        authStatus.textContent = `Não foi possível encerrar a sessão: ${error.message}`;
    }
}

authSignOutBtn.addEventListener("click", signOut);
signOutBtn.addEventListener("click", signOut);

window.repVendasRequest = async (path, options = {}) => {
    const user = auth.currentUser;
    if (!user) {
        throw new Error("Entre com sua conta Google para continuar.");
    }
    if ((user.email || "").toLowerCase() !== authorizedEmail) {
        throw new Error("Esta conta Google não está autorizada a acessar o RepVendasApp.");
    }

    const method = (options.method || "GET").toUpperCase();
    const payload = typeof options.body === "string"
        ? JSON.parse(options.body)
        : options.body || {};

    if (method === "GET" && path === "/state") {
        return loadState();
    }
    if (method === "POST" && path === "/clientes") {
        return createClient(payload);
    }
    const deleteClientMatch = /^\/clientes\/([^/]+)$/.exec(path);
    if (method === "DELETE" && deleteClientMatch) {
        return deleteClient(decodeURIComponent(deleteClientMatch[1]));
    }
    if (method === "POST" && path === "/visitas") {
        const cliente = requiredText(payload, "cliente");
        const dataAgendada = requiredText(payload, "dataAgendada");
        validateDate(dataAgendada);
        const visit = {
            cliente,
            dataAgendada,
            local: optionalText(payload, "local"),
            motivo: optionalText(payload, "motivo"),
            concluida: false
        };
        const document = await visitsRef.add(visit);
        return { ...visit, id: document.id };
    }

    const completeMatch = /^\/visitas\/([^/]+)\/concluir$/.exec(path);
    if (method === "PATCH" && completeMatch) {
        const visitId = decodeURIComponent(completeMatch[1]);
        const visitRef = visitsRef.doc(visitId);
        const visitSnapshot = await visitRef.get();
        if (!visitSnapshot.exists) {
            throw new Error(`Visita '${visitId}' não encontrada.`);
        }
        const clientName = (visitSnapshot.data().cliente || "").trim();
        await visitRef.update({ concluida: true });

        if (clientName) {
            await lastVisitsRef.doc(lastVisitDocumentId(clientName)).set({
                cliente: clientName,
                dataUltima: getTodayRecife()
            });
            const clientsSnapshot = await clientsRef.get();
            const matchingClients = clientsSnapshot.docs.filter(document =>
                (document.data().nome || "").trim().toLowerCase() === clientName.toLowerCase()
            );
            await Promise.all(matchingClients.map(document => document.ref.update({ status: "Ativo" })));
        }
        return { id: visitId, concluida: true };
    }

    const deleteMatch = /^\/visitas\/([^/]+)$/.exec(path);
    if (method === "DELETE" && deleteMatch) {
        const visitId = decodeURIComponent(deleteMatch[1]);
        const visitRef = visitsRef.doc(visitId);
        const visitSnapshot = await visitRef.get();
        if (!visitSnapshot.exists) {
            throw new Error(`Visita '${visitId}' não encontrada.`);
        }
        await visitRef.delete();
        return { id: visitId, excluida: true };
    }

    throw new Error(`Operação não suportada: ${method} ${path}`);
};

function notifyAuthenticated(user) {
    if (!user || (user.email || "").toLowerCase() !== authorizedEmail || notifiedUserId === user.uid) return;
    notifiedUserId = user.uid;
    window.dispatchEvent(new Event("repvendas:authenticated"));
}

auth.onAuthStateChanged(user => {
    if (!user) {
        authGate.hidden = false;
        signedInUser.hidden = true;
        authSignOutBtn.hidden = true;
        googleSignInBtn.hidden = false;
        retryConnectionBtn.hidden = true;
        if (!signInPending) {
            googleSignInBtn.disabled = false;
            authStatus.textContent = "Entre com sua conta Google autorizada para acessar os dados.";
        }
        notifiedUserId = null;
        return;
    }

    signInPending = false;
    googleSignInBtn.hidden = true;
    authSignOutBtn.hidden = false;
    signedInEmail.textContent = user.email || "Conta Google";
    signedInUser.hidden = false;
    if ((user.email || "").toLowerCase() !== authorizedEmail) {
        authGate.hidden = false;
        authStatus.textContent = "Esta conta Google não está autorizada a acessar o RepVendasApp.";
        retryConnectionBtn.hidden = true;
        notifiedUserId = null;
        return;
    }

    retryConnectionBtn.hidden = true;
    authStatus.textContent = "Validando acesso e carregando os dados...";
    notifyAuthenticated(user);
}, error => {
    signInPending = false;
    authGate.hidden = false;
    signedInUser.hidden = true;
    authSignOutBtn.hidden = true;
    googleSignInBtn.hidden = false;
    googleSignInBtn.disabled = false;
    retryConnectionBtn.hidden = true;
    authStatus.textContent = `Não foi possível inicializar o login: ${error.message}`;
});

window.addEventListener("load", () => notifyAuthenticated(auth.currentUser));

window.addEventListener("repvendas:ready", () => {
    authGate.hidden = true;
});

window.addEventListener("repvendas:error", event => {
    authGate.hidden = false;
    notifiedUserId = null;
    authStatus.textContent = event.detail?.message || "Não foi possível carregar o sistema.";
    retryConnectionBtn.hidden = false;
    googleSignInBtn.hidden = Boolean(auth.currentUser);
    authSignOutBtn.hidden = !auth.currentUser;
});
