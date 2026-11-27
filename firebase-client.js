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
const authGate = document.getElementById("authGate");
const authStatus = document.getElementById("authStatus");
const retryConnectionBtn = document.getElementById("retryConnectionBtn");
let notifiedUserId = null;
let anonymousSignInPending = false;

window.repVendasRequest = async (path, options = {}) => {
    const user = auth.currentUser;
    if (!user) {
        throw new Error("Conecte-se ao banco de dados para continuar.");
    }

    const headers = new Headers(options.headers || {});
    headers.set("Authorization", `Bearer ${await user.getIdToken()}`);
    let body = options.body;
    if (body && typeof body !== "string") {
        headers.set("Content-Type", "application/json");
        body = JSON.stringify(body);
    }

    const response = await fetch(`/api${path}`, { ...options, headers, body });
    let result;
    try {
        result = await response.json();
    } catch {
        throw new Error(`A API retornou uma resposta inválida (${response.status}).`);
    }
    if (!result || typeof result !== "object") {
        throw new Error("A API retornou uma resposta inválida.");
    }
    if (!response.ok) {
        throw new Error(result.error || `Falha na solicitação (${response.status}).`);
    }
    return result;
};

async function connectAnonymously() {
    if (anonymousSignInPending) return;
    anonymousSignInPending = true;
    retryConnectionBtn.hidden = true;
    retryConnectionBtn.disabled = true;
    authStatus.textContent = "Conectando ao banco de dados...";
    try {
        await auth.signInAnonymously();
    } catch (error) {
        authStatus.textContent = `Não foi possível conectar: ${error.message}. Verifique se o provedor Anônimo está ativado no Firebase.`;
        retryConnectionBtn.hidden = false;
        retryConnectionBtn.disabled = false;
        anonymousSignInPending = false;
    }
}

retryConnectionBtn.addEventListener("click", () => {
    if (auth.currentUser) {
        notifyAuthenticated(auth.currentUser);
    } else {
        connectAnonymously();
    }
});

function notifyAuthenticated(user) {
    if (!user || notifiedUserId === user.uid) return;
    notifiedUserId = user.uid;
    window.dispatchEvent(new Event("repvendas:authenticated"));
}

auth.onAuthStateChanged(user => {
    if (!user) {
        authGate.hidden = false;
        notifiedUserId = null;
        connectAnonymously();
        return;
    }

    anonymousSignInPending = false;
    retryConnectionBtn.hidden = true;
    authStatus.textContent = "Validando acesso e carregando os dados...";
    notifyAuthenticated(user);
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
});
