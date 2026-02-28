const { Router } = require("express");
const { PrismaClient } = require("@prisma/client");

const router = Router();
const prisma = new PrismaClient();

router.post("/", async (req, res) => {
    const { email, phoneNumber } = req.body;

    if (!email && !phoneNumber) {
        return res.status(400).json({ error: "email or phoneNumber is required" });
    }

    const phone = phoneNumber ? String(phoneNumber) : null;

    const matchingContacts = await prisma.contact.findMany({
        where: {
            deletedAt: null,
            OR: [
                ...(email ? [{ email }] : []),
                ...(phone ? [{ phoneNumber: phone }] : []),
            ],
        },
    });

    if (matchingContacts.length === 0) {
        const newContact = await prisma.contact.create({
            data: {
                email: email ?? null,
                phoneNumber: phone,
                linkedId: null,
                linkPrecedence: "primary",
            },
        });

        return res.status(200).json({
            contact: {
                primaryContatctId: newContact.id,
                emails: newContact.email ? [newContact.email] : [],
                phoneNumbers: newContact.phoneNumber ? [newContact.phoneNumber] : [],
                secondaryContactIds: [],
            },
        });
    }

    const primaryIds = new Set();
    for (const c of matchingContacts) {
        if (c.linkPrecedence === "primary") {
            primaryIds.add(c.id);
        } else if (c.linkedId) {
            primaryIds.add(c.linkedId);
        }
    }

    const allLinkedContacts = await prisma.contact.findMany({
        where: {
            deletedAt: null,
            OR: [
                { id: { in: Array.from(primaryIds) } },
                { linkedId: { in: Array.from(primaryIds) } },
            ],
        },
        orderBy: { createdAt: "asc" },
    });

    const primaries = allLinkedContacts
        .filter((c) => c.linkPrecedence === "primary")
        .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

    const truePrimary = primaries[0];

    for (const p of primaries.slice(1)) {
        await prisma.contact.update({
            where: { id: p.id },
            data: {
                linkedId: truePrimary.id,
                linkPrecedence: "secondary",
                updatedAt: new Date(),
            },
        });
    }

    const demotedIds = primaries.slice(1).map((p) => p.id);
    if (demotedIds.length > 0) {
        await prisma.contact.updateMany({
            where: { linkedId: { in: demotedIds }, deletedAt: null },
            data: { linkedId: truePrimary.id },
        });
    }

    const fullCluster = await prisma.contact.findMany({
        where: {
            deletedAt: null,
            OR: [{ id: truePrimary.id }, { linkedId: truePrimary.id }],
        },
        orderBy: { createdAt: "asc" },
    });

    // Collect all existing emails and phones in this cluster
    const existingEmails = new Set(fullCluster.map((c) => c.email).filter(Boolean));
    const existingPhones = new Set(fullCluster.map((c) => c.phoneNumber).filter(Boolean));

    // Check if incoming data brings something new
    const emailAlreadyExists = !email || existingEmails.has(email);
    const phoneAlreadyExists = !phone || existingPhones.has(phone);

    // Only create new secondary if at least one field has new info
    if (!(emailAlreadyExists && phoneAlreadyExists)) {
        await prisma.contact.create({
            data: {
                email: email ?? null,
                phoneNumber: phone,
                linkedId: truePrimary.id,
                linkPrecedence: "secondary",
            },
        });
    }

    const finalCluster = await prisma.contact.findMany({
        where: {
            deletedAt: null,
            OR: [{ id: truePrimary.id }, { linkedId: truePrimary.id }],
        },
        orderBy: { createdAt: "asc" },
    });

    const emails = [];
    const phoneNumbers = [];
    const secondaryContactIds = [];

    if (truePrimary.email) emails.push(truePrimary.email);
    if (truePrimary.phoneNumber) phoneNumbers.push(truePrimary.phoneNumber);

    for (const c of finalCluster) {
        if (c.id === truePrimary.id) continue;
        secondaryContactIds.push(c.id);
        if (c.email && !emails.includes(c.email)) emails.push(c.email);
        if (c.phoneNumber && !phoneNumbers.includes(c.phoneNumber))
            phoneNumbers.push(c.phoneNumber);
    }

    return res.status(200).json({
        contact: {
            primaryContatctId: truePrimary.id,
            emails,
            phoneNumbers,
            secondaryContactIds,
        },
    });
});

module.exports = router;
