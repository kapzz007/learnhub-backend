
const express = require("express");
const cors = require("cors");
const path = require("path");
const { MongoClient } = require("mongodb");

const app = express();
const PORT = process.env.PORT || 3000;

const client = new MongoClient(process.env.MONGODB_URI);

let db;

// Logger middleware
app.use((req, res, next) => {
    console.log(new Date().toISOString(), req.method, req.url);
    next();
});

// Middleware
app.use(cors());
app.use(express.json());

// Static image middleware
app.use("/images", express.static(
    path.join(__dirname, "images")
));

app.use("/images", (req, res) => {
    res.status(404).json({
        message: "Image not found"
    });
});

// Home route
app.get("/", (req, res) => {
    res.send("LearnHub API is running");
});

// GET - Retrieve all lessons
app.get("/lessons", async (req, res) => {
    const lessons = await db.collection("lesson")
        .find({})
        .toArray();

    res.json(lessons);
});

// POST - Save a new order
app.post("/orders", async (req, res) => {

    const { name, phone, lessonIDs, space } = req.body;

    if (
        typeof name !== "string" ||
        typeof phone !== "string" ||
        !/^[A-Za-z]+$/.test(name) ||
        !/^[0-9]+$/.test(phone) ||
        !Array.isArray(lessonIDs) ||
        lessonIDs.length === 0 ||
        !lessonIDs.every(id => Number.isInteger(id)) ||
        space !== lessonIDs.length
    ) {
        return res.status(400).json({
            message: "Invalid order details"
        });
    }

    const order = {
        name,
        phone,
        lessonIDs,
        space,
        date: new Date()
    };

    const result = await db.collection("order")
        .insertOne(order);

    res.status(201).json({
        message: "Order submitted successfully",
        orderId: result.insertedId
    });
});

// PUT - Update lesson information
app.put("/lessons/:id", async (req, res) => {

    const id = Number(req.params.id);

    const allowed = [
        "topic", "location", "price",
        "space", "icon", "image"
    ];

    const updates = req.body;
    const fields = Object.keys(updates);

    if (
        !Number.isInteger(id) ||
        fields.length === 0 ||
        !fields.every(field => allowed.includes(field))
    ) {
        return res.status(400).json({
            message: "Invalid lesson update"
        });
    }

    for (const field of fields) {
        const value = updates[field];

        if (field === "space") {
            if (!Number.isInteger(value) || value < 0) {
                return res.status(400).json({
                    message: "Invalid availability"
                });
            }
        } else if (field === "price") {
            if (typeof value !== "number" || value < 0) {
                return res.status(400).json({
                    message: "Invalid price"
                });
            }
        } else if (typeof value !== "string" || !value.trim()) {
            return res.status(400).json({
                message: "Invalid field value"
            });
        }
    }

    const result = await db.collection("lesson")
        .updateOne(
            { id: id },
            { $set: updates }
        );

    if (result.matchedCount === 0) {
        return res.status(404).json({
            message: "Lesson not found"
        });
    }

    res.json({
        message: "Lesson updated successfully"
    });
});

// Error handler
app.use((error, req, res, next) => {
    res.status(500).json({
        message: "Server error"
    });
});

// Connect MongoDB and start server
async function startServer() {

    try {

        await client.connect();

        db = client.db("learnhub");

        console.log("MongoDB connected successfully");

        app.listen(PORT, () => {
            console.log("Server running on port " + PORT);
        });

    } catch (error) {

        console.error("Database connection failed");

    }
}

startServer();
