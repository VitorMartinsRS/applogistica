const assert = require("node:assert/strict");
const test = require("node:test");

const {
    findDuplicateClient,
    normalizeClientName,
    hasOtherClientWithSameName,
    shouldDeleteClientHistory
} = require("./client-validation");

test("detects the same CPF/CNPJ despite punctuation", () => {
    const duplicate = findDuplicateClient(
        [{ documento: "123.456.789-00", nome: "Renato", cidade: "Recife", empresa: "Bardahl" }],
        { documento: "12345678900", nome: "Outro nome", cidade: "Olinda", empresa: "Triplo X" }
    );

    assert.deepEqual(duplicate, { type: "documento" });
});

test("uses normalized name, city, and company when a document is missing", () => {
    const duplicate = findDuplicateClient(
        [{ documento: "12.345.678/0001-90", nome: "Loja São José", cidade: "Recife", empresa: "Arla Eco 32" }],
        { documento: "", nome: "  LOJA Sao Jose ", cidade: "recife", empresa: "Arla Eco 32" }
    );

    assert.deepEqual(duplicate, { type: "cadastro" });
});

test("allows matching business details when both documents differ", () => {
    const duplicate = findDuplicateClient(
        [{ documento: "12345678000190", nome: "Loja Central", cidade: "Recife", empresa: "Bardahl" }],
        { documento: "98765432000100", nome: "Loja Central", cidade: "Recife", empresa: "Bardahl" }
    );

    assert.equal(duplicate, null);
});

test("does not flag the same name when city or company differs", () => {
    const duplicate = findDuplicateClient(
        [{ documento: "", nome: "Loja Central", cidade: "Recife", empresa: "Bardahl" }],
        { documento: "", nome: "Loja Central", cidade: "Olinda", empresa: "Bardahl" }
    );

    assert.equal(duplicate, null);
});

test("detects another client with the same name before deleting linked records", () => {
    assert.equal(
        hasOtherClientWithSameName(
            [{ id: "current", nome: "Loja Central" }, { id: "other", nome: " loja central " }],
            "current",
            "Loja Central"
        ),
        true
    );
});

test("preserves visits and history when deleting one of multiple same-name clients", () => {
    assert.equal(
        shouldDeleteClientHistory(
            [{ id: "current", nome: "Loja Central" }, { id: "other", nome: " loja central " }],
            "current",
            "Loja Central"
        ),
        false
    );
});

test("allows deleting visits and history when the client name is unique", () => {
    assert.equal(
        shouldDeleteClientHistory([{ id: "current", nome: "Loja Central" }], "current", "Loja Central"),
        true
    );
});

test("normalizes client names the same way as visit associations", () => {
    assert.equal(normalizeClientName("  Loja Central  "), "loja central");
    assert.equal(
        hasOtherClientWithSameName([{ id: "current", nome: "Loja Central" }], "current", "Loja Central"),
        false
    );
});
