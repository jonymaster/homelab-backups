import os

import pytest

from routes import filesystem


@pytest.fixture
def roots(tmp_path, monkeypatch):
    allowed = tmp_path / "source"
    (allowed / "photos").mkdir(parents=True)
    (tmp_path / "secret").mkdir()
    monkeypatch.setattr(filesystem, "ALLOWED_ROOTS", [str(allowed)])
    return tmp_path, allowed


def test_lists_allowed_directory(client, roots):
    _, allowed = roots
    response = client.get("/list-directory", params={"path": str(allowed)})
    assert response.status_code == 200
    assert response.json() == {"directories": ["photos"]}


def test_rejects_outside_path(client, roots):
    tmp_path, _ = roots
    assert client.get("/list-directory", params={"path": str(tmp_path / "secret")}).status_code == 403
    assert client.get("/list-directory", params={"path": "/etc"}).status_code == 403


def test_rejects_dotdot_escape(client, roots):
    _, allowed = roots
    path = os.path.join(str(allowed), "..", "secret")
    assert client.get("/list-directory", params={"path": path}).status_code == 403


def test_rejects_sibling_prefix(client, roots):
    tmp_path, allowed = roots
    sibling = tmp_path / "source-evil"
    sibling.mkdir()
    assert client.get("/list-directory", params={"path": str(sibling)}).status_code == 403


def test_default_roots():
    assert filesystem.ALLOWED_ROOTS == ["/app/source", "/app/destination"]


@pytest.fixture
def dest(tmp_path, monkeypatch):
    root = tmp_path / "destination"
    root.mkdir()
    monkeypatch.setattr(filesystem, "WRITABLE_ROOTS", [str(root)])
    return root


def test_creates_directory(client, dest):
    response = client.post("/create-directory", json={"path": str(dest / "photos")})
    assert response.status_code == 201
    assert (dest / "photos").is_dir()


def test_create_existing_directory_conflicts(client, dest):
    (dest / "photos").mkdir()
    assert client.post("/create-directory", json={"path": str(dest / "photos")}).status_code == 409


def test_create_needs_existing_parent(client, dest):
    assert client.post("/create-directory", json={"path": str(dest / "a" / "b")}).status_code == 400
    assert not (dest / "a").exists()


def test_create_outside_destination_forbidden(client, dest, tmp_path):
    for path in [str(dest), str(tmp_path / "elsewhere"), str(dest / ".." / "escape"), "/etc/x"]:
        assert client.post("/create-directory", json={"path": path}).status_code == 403
    assert not (tmp_path / "escape").exists()


def test_create_rejects_hidden_names(client, dest):
    assert client.post("/create-directory", json={"path": str(dest / ".hidden")}).status_code == 422


def test_list_missing_directory_is_404(client, roots):
    _, allowed = roots
    assert client.get("/list-directory", params={"path": str(allowed / "new")}).status_code == 404
