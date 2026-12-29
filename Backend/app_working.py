import os
from uuid import UUID

from dotenv import load_dotenv
from flask import Flask, jsonify, request
from postgrest import APIError
from supabase import Client, create_client

load_dotenv(override=True)

app = Flask(__name__)

supabase: Client = create_client(
    os.environ.get("SUPABASE_URL"),
    os.environ.get("SUPABASE_SECRET_KEY"),
)


@app.after_request
def enable_cors(response):
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    return response


def valid_uuid(value):
    """Return a normalized UUID string, or None for invalid input."""
    try:
        return str(UUID(str(value)))
    except (TypeError, ValueError, AttributeError):
        return None


def api_error(error):
    return jsonify({"error": error.message}), 500


@app.route("/")
def index():
    try:
        users = supabase.table("users").select("email").execute().data
    except APIError as error:
        return f"<p>Error loading users: {error.message}</p>", 500

    html = "<h1>users</h1><ul>"
    for user in users:
        html += f"<li>{user['email']}</li>"
    html += "</ul>"
    return html


@app.get("/api/events")
def list_events():
    try:
        response = supabase.table("events").select("*").execute()
        return jsonify(response.data)
    except APIError as error:
        return api_error(error)


@app.get("/api/events/<event_id>")
def get_event(event_id):
    event_id = valid_uuid(event_id)
    if event_id is None:
        return jsonify({"error": "event id must be a UUID"}), 400

    try:
        response = (
            supabase.table("events")
            .select("*")
            .eq("id", event_id)
            .maybe_single()
            .execute()
        )
        if response.data is None:
            return jsonify({"error": "event not found"}), 404
        return jsonify(response.data)
    except APIError as error:
        return api_error(error)


@app.post("/api/registrations")
def create_registration():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "request body must be a JSON object"}), 400

    user_id = valid_uuid(body.get("user_id"))
    event_id = valid_uuid(body.get("event_id"))
    if user_id is None or event_id is None:
        return jsonify({"error": "user_id and event_id must be valid UUIDs"}), 400

    try:
        event_response = (
            supabase.table("events")
            .select("id, capacity")
            .eq("id", event_id)
            .maybe_single()
            .execute()
        )
        event = event_response.data
        if event is None:
            return jsonify({"error": "event not found"}), 404

        existing = (
            supabase.table("registrations")
            .select("id")
            .eq("user_id", user_id)
            .eq("event_id", event_id)
            .limit(1)
            .execute()
        ).data
        if existing:
            return jsonify({"error": "user is already registered for this event"}), 409

        capacity = event.get("capacity")
        if capacity is not None:
            registrations = (
                supabase.table("registrations")
                .select("id", count="exact")
                .eq("event_id", event_id)
                .execute()
            )
            if registrations.count is not None and registrations.count >= capacity:
                return jsonify({"error": "event is full"}), 409

        created = (
            supabase.table("registrations")
            .insert({"user_id": user_id, "event_id": event_id})
            .execute()
        )
        return jsonify(created.data[0]), 201
    except APIError as error:
        if getattr(error, "code", None) in {"23505", "409"}:
            return jsonify({"error": "user is already registered for this event"}), 409
        if getattr(error, "code", None) == "23503":
            return jsonify({"error": "user or event does not exist"}), 400
        return api_error(error)


@app.get("/api/me/registrations")
def my_registrations():
    user_id = valid_uuid(request.args.get("user_id"))
    if user_id is None:
        return jsonify({"error": "a valid user_id query parameter is required"}), 400

    try:
        response = (
            supabase.table("registrations")
            .select("*, events(*)")
            .eq("user_id", user_id)
            .execute()
        )
        return jsonify(response.data)
    except APIError as error:
        return api_error(error)


@app.get("/api/events/<event_id>/registrations")
def event_registrations(event_id):
    event_id = valid_uuid(event_id)
    organizer_id = valid_uuid(request.args.get("organizer_id"))
    if event_id is None:
        return jsonify({"error": "event id must be a UUID"}), 400
    if organizer_id is None:
        return jsonify({"error": "a valid organizer_id query parameter is required"}), 400

    try:
        event_response = (
            supabase.table("events")
            .select("id, organizer_id")
            .eq("id", event_id)
            .maybe_single()
            .execute()
        )
        event = event_response.data
        if event is None:
            return jsonify({"error": "event not found"}), 404
        if event.get("organizer_id") != organizer_id:
            return jsonify({"error": "organizer_id does not own this event"}), 403

        response = (
            supabase.table("registrations")
            .select("*, users(id, email)")
            .eq("event_id", event_id)
            .execute()
        )
        return jsonify(response.data)
    except APIError as error:
        return api_error(error)


if __name__ == "__main__":
    app.run(host="127.0.0.1", debug=True)
