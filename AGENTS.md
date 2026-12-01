<!-- bmad:context -->
<!-- Verified 2026-12-01 (chưa có git, chưa có SHA). Managed by bmad-project-context; edits inside this block are replaced on refresh. Keep anything you want preserved outside the markers. -->

## FinanceApp (Lumen)

Ứng dụng quản lý tài chính cá nhân. `api/Lumen.Api`: ASP.NET Core 10 + EF Core, JWT. `web`: Angular 22, npm. Kế hoạch và tài liệu BMad nằm trong `_bmad-output/`; hướng dẫn thiết kế UI trong `web/DESIGN.md`.

## Policy

- Chỉ sửa giao diện qua token trong `web/src/styles.scss` và `web/DESIGN.md`; đổi phong cách thiết kế phải hỏi người dùng trước.
- Không commit secret thật: `Jwt:Key` ở môi trường thật chỉ đặt qua biến môi trường `Jwt__Key`.
- Không sửa tay `api/Lumen.Api/Data/Migrations/`: tạo bằng `dotnet ef`. Không commit `App_Data/`, `web/dist/`, `bin/`, `obj/`.

## Where things are

- API: `Controllers/`, nghiệp vụ sổ cái ở `Services/Ledger.cs`, entity ở `Domain/Entities.cs`.
- Web: `web/src/app/core/` (api, store, auth), `features/` (mỗi màn hình một file), `shared/`.

## Running and verifying

- Cần .NET SDK 10 và Node 22; web dùng npm (`packageManager: npm@11`).
- Chạy API: `cd api/Lumen.Api && dotnet run` (http://localhost:5073). Chạy web: `cd web && npm start` (http://localhost:4200).
- Development dùng SQL Server local (`appsettings.Development.json`), không phải SQLite như `api/README.md` ghi. Muốn chạy SQLite, đặt `Database:Provider=Sqlite` và `ConnectionStrings:Default=Data Source=App_Data/lumen.db`.
- Tạo migration: `dotnet tool restore` rồi `dotnet ef migrations add <Tên>` trong `api/Lumen.Api`. Model migration là của SQL Server.
- Test web: `cd web && npm test` (Vitest).

## Conventions that differ from defaults

- Mọi chữ hiển thị cho người dùng bằng tiếng Việt; code, tên biến, commit bằng tiếng Anh.
- Số dư luôn tính từ sổ cái, không lưu cột số dư; chuyển khoản không phải thu/chi; xoá là soft delete; mọi bản ghi lọc theo chủ sở hữu (`Services/Ledger.cs`).
- Prettier: printWidth 100, single quote; số dùng tabular figures.

## Known pitfalls

- `api/README.md` mô tả sai DB Development (nói SQLite + `EnsureCreated`); `Program.cs` chỉ dùng `EnsureCreated` cho SQLite.

<!-- /bmad:context -->
