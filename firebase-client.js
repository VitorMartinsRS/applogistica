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
const googleSignInBtn = document.getElementById("googleSignInBtn");
const authSignOutBtn = document.getElementById("authSignOutBtn");
const signOutBtn = document.getElementById("signOutBtn");
const signedInUser = document.getElementById("signedInUser");
const signedInEmail = document.getElementById("signedInEmail");
let notifiedUserId = null;

window.repVendasRequest = async (path, options = {}) => {
    const user = auth.currentUser;
    if (!user) {
        throw new Error("Entre com sua conta Google para continuar.");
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

googleSignInBtn.addEventListener("click", async () => {
    authStatus.textContent = "Abrindo o login do Google...";
    googleSignInBtn.disabled = true;
    try {
        const provider = new firebase.auth.GoogleAuthProvider();
        await auth.signInWithPopup(provider);
    } catch (error) {
        authStatus.textContent = `Não foi possível entrar: ${error.message}`;
        googleSignInBtn.disabled = false;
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

function notifyAuthenticated(user) {
    if (!user || notifiedUserId === user.uid) return;
    notifiedUserId = user.uid;
    window.dispatchEvent(new Event("repvendas:authenticated"));
}

auth.onAuthStateChanged(user => {
    googleSignInBtn.hidden = Boolean(user);
    authSignOutBtn.hidden = !user;
    if (!user) {
        signedInUser.hidden = true;
        authGate.hidden = false;
        authStatus.textContent = "Entre com sua conta Google para acessar os dados.";
        googleSignInBtn.disabled = false;
        notifiedUserId = null;
        return;
    }

    authStatus.textContent = "Validando acesso e carregando os dados...";
    signedInEmail.textContent = user.email || "Conta Google";
    notifyAuthenticated(user);
});

window.addEventListener("load", () => notifyAuthenticated(auth.currentUser));

window.addEventListener("repvendas:ready", () => {
    authGate.hidden = true;
    signedInUser.hidden = false;
});

window.addEventListener("repvendas:error", event => {
    authGate.hidden = false;
    signedInUser.hidden = true;
    authStatus.textContent = event.detail?.message || "Não foi possível carregar o sistema.";
});
