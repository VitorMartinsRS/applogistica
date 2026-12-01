(() => {
    function normalizeClientText(value) {
        return String(value || "")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .trim()
            .replace(/\s+/g, " ")
            .toLocaleLowerCase("pt-BR");
    }

    function normalizeClientDocument(value) {
        return String(value || "").replace(/\D/g, "");
    }

    function normalizeClientName(value) {
        return String(value || "").trim().toLowerCase();
    }

    function hasOtherClientWithSameName(clients, clientId, clientName) {
        const normalizedName = normalizeClientName(clientName);
        return Boolean(normalizedName) && clients.some(client =>
            client.id !== clientId && normalizeClientName(client.nome) === normalizedName
        );
    }

    function shouldDeleteClientHistory(clients, clientId, clientName) {
        return !hasOtherClientWithSameName(clients, clientId, clientName);
    }

    function findDuplicateClient(existingClients, candidate) {
        const candidateDocument = normalizeClientDocument(candidate.documento);
        const candidateName = normalizeClientText(candidate.nome);
        const candidateCity = normalizeClientText(candidate.cidade);
        const candidateCompany = normalizeClientText(candidate.empresa);

        for (const existing of existingClients) {
            const existingDocument = normalizeClientDocument(existing.documento);
            if (candidateDocument && existingDocument) {
                if (candidateDocument === existingDocument) {
                    return { type: "documento" };
                }
                continue;
            }

            if (
                candidateName === normalizeClientText(existing.nome) &&
                candidateCity === normalizeClientText(existing.cidade) &&
                candidateCompany === normalizeClientText(existing.empresa)
            ) {
                return { type: "cadastro" };
            }
        }

        return null;
    }

    if (typeof module !== "undefined" && module.exports) {
        module.exports = {
            findDuplicateClient,
            normalizeClientName,
            hasOtherClientWithSameName,
            shouldDeleteClientHistory
        };
    } else {
        window.repVendasClientValidation = {
            findDuplicateClient,
            normalizeClientName,
            hasOtherClientWithSameName,
            shouldDeleteClientHistory
        };
    }
})();
