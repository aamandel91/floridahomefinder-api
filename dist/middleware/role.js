export function requireRole(...roles) {
    return (req, res, next) => {
        const userRole = req.user?.role;
        if (userRole === undefined) {
            res.status(401).json({ message: 'Unauthorized' });
            return;
        }
        const allowed = roles.some(r => String(r) === String(userRole) || Number(r) === Number(userRole));
        if (!allowed) {
            res.status(403).json({ message: 'Forbidden' });
            return;
        }
        next();
    };
}
//# sourceMappingURL=role.js.map