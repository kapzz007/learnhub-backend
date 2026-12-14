
const express = require("express");
const cors = require("cors");
const path = require("path");
const { MongoClient } = require("mongodb");

const app = express();
const PORT = process.env.PORT || 3000;

let client;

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

    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
        return res.status(400).json({message: "JSON order object required"});
    }

    const { name, phone, lessonIDs, space } = req.body;

    if (
        typeof name !== "string" ||
        typeof phone !== "string" ||
        !/^[A-Za-z]+$/.test(name) ||
        !/^[0-9]+$/.test(phone) ||
        !Array.isArray(lessonIDs) ||
        lessonIDs.length === 0 ||
        !lessonIDs.every(id => Number.isInteger(id) && id > 0) ||
        space !== lessonIDs.length
    ) {
        return res.status(400).json({
            message: "Invalid order details"
        });
    }

    const uniqueIDs = [...new Set(lessonIDs)];
    const existingLessons = await db.collection("lesson")
        .find({id: {$in: uniqueIDs}}).toArray();

    if (uniqueIDs.some(id => !existingLessons.some(lesson => lesson.id === id))) {
        return res.status(400).json({message: "Unknown lesson ID"});
    }

    for (const lesson of existingLessons) {
        const requested = lessonIDs.filter(id => id === lesson.id).length;
        if (!Number.isInteger(lesson.space) || lesson.space < requested) {
            return res.status(409).json({message: "Not enough available spaces"});
        }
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
    if (!updates || typeof updates !== "object" || Array.isArray(updates)) {
        return res.status(400).json({message: "JSON update object required"});
    }
    const fields = Object.keys(updates);

    if (
        !Number.isInteger(id) || id <= 0 ||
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
            if (!Number.isFinite(value) || value < 0) {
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


// Search lessons by subject, location, price or availability
app.get("/search", async (req, res) => {
    const {q = "", teacher = ""} = req.query;
    if (typeof q !== "string" || q.length > 200 ||
        typeof teacher !== "string" ||
        (teacher !== "" && (!/^\d+$/.test(teacher) || Number(teacher) <= 0))) {
        return res.status(400).json({message: "Invalid search parameters"});
    }
    const query = q.trim().toLowerCase();
    const lessons = await db.collection("lesson").find({}).toArray();

    let results = lessons.filter(lesson =>
        [lesson.topic, lesson.location, lesson.price, lesson.space]
            .some(value => String(value).toLowerCase().includes(query))
    );

    if (teacher !== "") {
        const teacherRecord = await db.collection("teacher").findOne({
            id: Number(teacher)
        });

        results = teacherRecord
            ? results.filter(lesson => teacherRecord.lessonIDs.includes(lesson.id))
            : [];
    }

    res.json(results);
});

// Retrieve all teachers
app.get("/teachers", async (req, res) => {
    const teachers = await db.collection("teacher").find({}).toArray();
    res.json(teachers);
});

// Count purchased spaces for a lesson
app.get("/enrolment/:lessonid", async (req, res) => {
    const id = Number(req.params.lessonid);

    if (!Number.isInteger(id)) {
        return res.status(400).json({message: "Invalid lesson ID"});
    }

    const lesson = await db.collection("lesson").findOne({id});

    if (!lesson) {
        return res.status(404).json({message: "Lesson not found"});
    }

    const orders = await db.collection("order")
        .find({lessonIDs: id}).toArray();

    let enrolment = 0;

    for (const order of orders) {
        enrolment += order.lessonIDs.filter(item => item === id).length;
    }

    res.json({lessonId: id, enrolment});
});

// Unknown routes
app.use((req, res) => {
    res.status(404).json({message: "Route not found"});
});

// Error handler
app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type === "entity.parse.failed") {
        return res.status(400).json({message: "Invalid JSON body"});
    }
    console.error("Request failed:", error.name || "Error");
    res.status(500).json({message: "Server error"});
});

// Connect MongoDB and start server
async function startServer() {
    if (!process.env.MONGODB_URI) {
        console.error("MONGODB_URI is not configured");
        process.exitCode = 1;
        return;
    }

    try {
        client = new MongoClient(process.env.MONGODB_URI);
        await client.connect();

        db = client.db("learnhub");

        console.log("MongoDB connected successfully");

        app.listen(PORT, () => {
            console.log("Server running on port " + PORT);
        });

    } catch (error) {

        console.error("Database connection failed");
        process.exitCode = 1;
        if (client) await client.close().catch(() => {});

    }
}

startServer();
