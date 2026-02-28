const express = require("express");
const identifyRouter = require("./routes/identify");

const app = express();
app.use(express.json());

app.use("/identify", identifyRouter);

app.get("/", (req, res) => {
    res.json({ message: "Bitespeed Identity Service is running!" });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
